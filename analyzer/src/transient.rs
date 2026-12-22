//! Transient arrays (docs/transient_arrays_design.md).
//!
//! An array no heap cell ever referred to is dead when the function that made it, or the caller it was returned to,
//! returns. The runtime keeps a log of such arrays: a site this pass picks logs its array and marks it "never stored";
//! what would store a reference to it (`ts_tr_keep`) clears the mark; a function that made logged arrays gives back, at
//! its return, those still marked that were made since it began (`ts_tr_leave`), all but the one it returns.
//!
//! The pass is a may-flow analysis: `flow` holds, for every function, the locals that may hold a marked array. It
//! starts from the picked sites and follows copies, the arguments and the results of calls the program resolves and
//! the builtins that return an operand. Any other use of such a local may retain it, and gets a `ts_tr_keep` before
//! it: `uses` lists the uses that do not retain, every instruction by name, so that an instruction it does not know
//! does not compile. A value read from a field, an element, a global or a capture is never marked: it was kept when it
//! was stored.
//!
//! What the analysis finds is the emitter's to write (`Hook`): it is asked for one body at a time, by the address of
//! the instruction, since a function is emitted more than once (its wide entry is a copy).

use crate::codegen::AllocStrategy;
use crate::escape_ir::*;
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// What the pass asks of the emitter.
pub struct Host<'a> {
    /// The literal's array is a young heap cell with a site id.
    pub site: &'a dyn Fn(SiteId) -> bool,
    /// The function has a direct entry: its generic entry, which a call the program does not resolve enters, forwards to
    /// it and keeps the result.
    pub direct: &'a dyn Fn(u32) -> bool,
    /// The class methods whose direct entry a call by name (receiver's class, name, the class is certain) may enter.
    pub methods: &'a dyn Fn(u32, u32, bool) -> Vec<u32>,
}

/// How an instruction uses a local it reads.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Use {
    /// Reads it, and holds it no longer than the instruction.
    Borrow,
    /// The instruction's result may be the value itself.
    Alias,
    /// Anything else.
    Retain,
}

/// A builtin with a receiver, on an array receiver: the receiver's use and the arguments'.
/// `callback`: the runtime calls the first argument with (element, index, receiver).
struct ArrayBuiltin {
    recv: Use,
    args: Use,
    callback: bool,
    /// the result is an array nothing else refers to
    fresh: bool,
}

fn array_builtin(name: &str) -> Option<ArrayBuiltin> {
    use Use::*;
    let b = |recv, args, callback, fresh| Some(ArrayBuiltin { recv, args, callback, fresh });
    match name {
        "array.slice" => b(Borrow, Retain, false, true),
        // an array among the arguments is copied element by element; the runtime keeps one it appends whole
        "array.concat" => b(Borrow, Borrow, false, true),
        "array.map" | "array.filter" => b(Borrow, Retain, true, true),
        "array.every" | "array.some" | "array.forEach" | "array.find" | "array.findIndex" => b(Borrow, Retain, true, false),
        "array.includes" | "array.indexOf" | "array.lastIndexOf" => b(Borrow, Borrow, false, false),
        "array.join" | "array.at" | "array.pop" | "array.shift" | "array.push" | "array.unshift" => b(Borrow, Retain, false, false),
        "array.spliceDrop" => b(Borrow, Retain, false, false),
        // the comparator gets elements alone
        "array.sort" | "array.reverse" | "array.fill" => b(Alias, Retain, false, false),
        "array.toSorted" => b(Borrow, Retain, false, true),
        _ => None,
    }
}

fn base_name(builtin: &str) -> &str {
    builtin.split(':').next().unwrap_or(builtin)
}

/// Calls `f(local, how)` for every local `inst` reads itself (not its nested blocks). The locals a call the program
/// resolves passes are not here: `resolved_call` has them. `safe_callbacks`: the locals that hold a closure of the
/// program that cannot see a third argument.
fn uses(inst: &Inst, safe_callbacks: &BTreeSet<u32>, f: &mut dyn FnMut(LocalId, Use)) {
    use Use::*;
    match inst {
        Inst::AllocObject { proto, .. } => {
            if let Some(p) = proto {
                f(*p, Retain)
            }
        }
        Inst::AllocArray { .. } | Inst::LoadBuiltinFn { .. } | Inst::LoadGlobal { .. } | Inst::Const { .. } => {}
        Inst::AllocClosure { captures, .. } | Inst::AllocClassValue { captures, .. } => {
            for c in captures {
                f(c.cell, Retain);
            }
        }
        Inst::Copy { src, .. } => f(*src, Alias),
        // (a getter would get the receiver)
        Inst::LoadField { obj, .. } => f(*obj, Retain),
        Inst::StoreField { obj, src, .. } => {
            f(*obj, Retain);
            f(*src, Retain);
        }
        Inst::LoadMethodValue { recv, .. } => f(*recv, Retain),
        Inst::NewDynamic { callee, args, .. } => {
            f(*callee, Retain);
            args.iter().for_each(|a| f(*a, Retain));
        }
        Inst::LoadElem { arr, .. } => f(*arr, Borrow),
        Inst::StoreElem { arr, src } => {
            f(*arr, Borrow);
            f(*src, Retain);
        }
        Inst::Call { callee, recv, args, .. } => {
            if let CalleeRef::Value { local } = callee {
                f(*local, Retain);
            }
            recv.iter().chain(args.iter()).for_each(|a| f(*a, Retain));
        }
        Inst::CallSpread { callee, recv, arg_specs, .. } => {
            if let CalleeRef::Value { local } = callee {
                f(*local, Retain);
            }
            recv.iter().for_each(|a| f(*a, Retain));
            for s in arg_specs {
                match s {
                    ArgSpec::Single { local } => f(*local, Retain),
                    // (its elements are passed, never the array)
                    ArgSpec::Spread { local } => f(*local, Borrow),
                }
            }
        }
        // (a function's results are the caller's: `run` follows them)
        Inst::Return { src } => src.iter().for_each(|v| f(*v, Alias)),
        Inst::Yield { operand, .. } | Inst::Await { operand, .. } => f(*operand, Retain),
        Inst::Throw { src } | Inst::StoreGlobal { src, .. } | Inst::Print { src } => f(*src, Retain),
        Inst::TryCatch { .. } | Inst::Break { .. } | Inst::Continue { .. } => {}
        Inst::BinOp { op, lhs, rhs, .. } => {
            // (any other operator may convert an operand through a method of the program's)
            let how = if matches!(op.as_str(), "===" | "!==") { Borrow } else { Retain };
            f(*lhs, how);
            f(*rhs, how);
        }
        Inst::UnOp { op, operand, .. } => {
            f(*operand, if matches!(op.as_str(), "!" | "typeof" | "isundef" | "nullish") { Borrow } else { Retain })
        }
        Inst::LoadIndex { arr, index, .. } => {
            f(*arr, Borrow);
            f(*index, Retain);
        }
        Inst::StoreIndex { arr, index, src, .. } => {
            f(*arr, Borrow);
            f(*index, Retain);
            f(*src, Retain);
        }
        Inst::ArrayLen { arr, .. } => f(*arr, Borrow),
        Inst::StringLen { src, .. } | Inst::GenericLen { src, .. } => f(*src, Borrow),
        Inst::ArrayPush { arr, src } => {
            f(*arr, Borrow);
            f(*src, Retain);
        }
        Inst::ArrayPushAll { arr, src } => {
            f(*arr, Borrow);
            f(*src, Borrow);
        }
        Inst::HasField { obj, .. } | Inst::GetProto { obj, .. } | Inst::DeleteField { obj, .. } => f(*obj, Retain),
        Inst::HasFieldDynamic { obj, key, .. } | Inst::LoadFieldDynamic { obj, key, .. } => {
            f(*obj, Retain);
            f(*key, Retain);
        }
        Inst::StoreFieldDynamic { obj, key, src } => {
            f(*obj, Retain);
            f(*key, Retain);
            f(*src, Retain);
        }
        Inst::ArraySlice { arr, start, .. } => {
            f(*arr, Borrow);
            f(*start, Retain);
        }
        Inst::ObjectRest { src, .. } => f(*src, Retain),
        Inst::ObjectCopyProps { dst, src } => {
            f(*dst, Retain);
            f(*src, Retain);
        }
        Inst::ConstructResult { inst, ret, .. } => {
            f(*inst, Retain);
            f(*ret, Retain);
        }
        Inst::LoadClassProto { .. } | Inst::NewMap { .. } | Inst::NewSet { .. } => {}
        Inst::StoreProtoMethod { src, .. } => f(*src, Retain),
        Inst::StoreMethod { obj, src, .. } => {
            f(*obj, Retain);
            f(*src, Retain);
        }
        Inst::SetProto { obj, proto, .. } => {
            f(*obj, Retain);
            f(*proto, Retain);
        }
        Inst::CallBuiltin { builtin, recv, args, .. } => match array_builtin(base_name(builtin)) {
            Some(b) => {
                let seen = b.callback && !args.first().is_some_and(|c| safe_callbacks.contains(&c.0));
                f(*recv, if seen { Retain } else { b.recv });
                args.iter().for_each(|a| f(*a, b.args));
            }
            None => {
                f(*recv, Retain);
                args.iter().for_each(|a| f(*a, Retain));
            }
        },
        Inst::CallBuiltinStatic { builtin, args, .. } => {
            let how = match base_name(builtin) {
                "forof.arraySource" => Alias,
                "array.isArray" | "instanceof.class" => Borrow,
                _ => Retain,
            };
            args.iter().for_each(|a| f(*a, how));
        }
        Inst::Loop { cond, .. } | Inst::If { cond, .. } => f(*cond, Borrow),
    }
}

/// The local `inst` defines.
fn def(inst: &Inst) -> Option<LocalId> {
    crate::string_plan::inst_def_local(inst).map(LocalId)
}

fn blocks(inst: &Inst) -> Vec<&Vec<Inst>> {
    match inst {
        Inst::Loop { cond_body, body, .. } => vec![cond_body, body],
        Inst::If { then_body, else_body, .. } => vec![then_body, else_body],
        Inst::TryCatch { try_body, catch_body, finally_body, .. } => vec![try_body, catch_body, finally_body],
        _ => vec![],
    }
}

fn walk<'a>(body: &'a [Inst], f: &mut dyn FnMut(&'a Inst)) {
    for inst in body {
        f(inst);
        for b in blocks(inst) {
            walk(b, f);
        }
    }
}

/// An array made here that nothing else refers to: a literal's site, or a builtin's result.
fn fresh(inst: &Inst, site_ok: &dyn Fn(SiteId) -> bool) -> Option<LocalId> {
    match inst {
        Inst::AllocArray { dst, site, .. } => site_ok(*site).then_some(*dst),
        Inst::ArraySlice { dst, .. } => Some(*dst),
        Inst::CallBuiltin { dst: Some(d), builtin, .. } if array_builtin(base_name(builtin)).is_some_and(|b| b.fresh) => Some(*d),
        Inst::CallBuiltin { dst: Some(d), builtin, .. } if base_name(builtin) == "string.split" => Some(*d),
        Inst::CallBuiltinStatic { dst: Some(d), builtin, .. } if base_name(builtin) == "array.newLength" => Some(*d),
        _ => None,
    }
}

/// A call that may return a marked array, by the functions it may enter.
struct Resolved {
    targets: Vec<usize>,
    /// the arguments, when they are the targets' parameters (a call the devirtualizer resolved)
    argv: Option<Vec<u32>>,
    dst: Option<u32>,
}

struct Func {
    /// an argument is a parameter and nothing else sees it: no `arguments`, no rest parameter, no coroutine
    open: bool,
    /// its body may log arrays (a coroutine's frame is a heap cell; the module's initialization runs once)
    logs: bool,
    /// a call the program does not resolve gets its result through an entry that keeps it
    returns_marked: bool,
    params: Vec<u32>,
    copies: Vec<(u32, u32)>,
    calls: Vec<Resolved>,
    returns: Vec<u32>,
    seeds: Vec<u32>,
}

pub struct Analysis {
    /// function id -> its index
    index: BTreeMap<u32, usize>,
    funcs: Vec<Func>,
    /// the locals that may hold a marked array
    flow: Vec<BTreeSet<u32>>,
    /// the function's result may be a marked array
    returning: Vec<bool>,
    /// the instructions whose fresh array is logged, by position in a walk
    picked: Vec<BTreeSet<usize>>,
    safe_callbacks: Vec<BTreeSet<u32>>,
}

/// The function sees its arguments through its parameters alone, for the length of the call.
fn plain_params(f: &Function) -> bool {
    let mut arguments = false;
    walk(&f.body, &mut |i| {
        if let Inst::CallBuiltinStatic { builtin, .. } = i {
            arguments |= builtin.starts_with("arguments.");
        }
    });
    !f.is_async && !f.is_generator && f.rest_param.is_none() && !arguments
}

/// Whether the local at `params[k]` of every function is surely kept in its first straight line; and the same for a
/// value defined at an instruction: a site whose array is always kept gains nothing from the log.
struct Kept<'a> {
    program: &'a Program,
    index: &'a BTreeMap<u32, usize>,
    open: &'a [bool],
    memo: std::cell::RefCell<BTreeMap<(usize, u32), bool>>,
}

impl<'a> Kept<'a> {
    fn param(&self, func: usize, local: u32) -> bool {
        if let Some(k) = self.memo.borrow().get(&(func, local)) {
            return *k;
        }
        self.memo.borrow_mut().insert((func, local), false);
        let k = self.after(func, &self.program.functions[func].body, &mut std::iter::once(local).collect());
        self.memo.borrow_mut().insert((func, local), k);
        k
    }

    /// `held` (the names of one value) is kept on every path through `body`, as far as a scan sees.
    fn after(&self, func: usize, body: &[Inst], held: &mut BTreeSet<u32>) -> bool {
        let none = BTreeSet::new();
        for inst in body {
            let mut kept = false;
            match inst {
                Inst::Call { callee, recv, args, .. } => {
                    let argv: Vec<u32> = recv.iter().chain(args.iter()).map(|a| a.0).collect();
                    for (k, a) in argv.iter().enumerate() {
                        if !held.contains(a) {
                            continue;
                        }
                        kept |= match callee {
                            CalleeRef::Direct { func } => match self.index.get(&func.0) {
                                Some(&g) if self.open[g] => match self.program.functions[g].params.get(k) {
                                    Some(p) => self.param(g, p.0),
                                    None => false,
                                },
                                _ => true,
                            },
                            CalleeRef::Set { funcs } => funcs.iter().all(|f| match self.index.get(&f.0) {
                                Some(&g) if self.open[g] => self.program.functions[g].params.get(k).is_some_and(|p| self.param(g, p.0)),
                                _ => true,
                            }),
                            _ => true,
                        };
                    }
                }
                _ => uses(inst, &none, &mut |l, how| kept |= how == Use::Retain && held.contains(&l.0)),
            }
            if kept {
                return true;
            }
            match inst {
                Inst::If { then_body, else_body, .. } => {
                    if self.after(func, then_body, &mut held.clone()) && self.after(func, else_body, &mut held.clone()) {
                        return true;
                    }
                }
                Inst::Return { .. } | Inst::Throw { .. } | Inst::Break { .. } | Inst::Continue { .. } => return false,
                Inst::Copy { dst, src } if held.contains(&src.0) => {
                    held.insert(dst.0);
                }
                _ => {
                    if let Some(d) = def(inst) {
                        held.remove(&d.0);
                    }
                }
            }
        }
        false
    }

    /// The positions (in a walk of the function) of the fresh arrays that are surely kept.
    fn sites(&self, func: usize, host: &Host) -> BTreeSet<usize> {
        let mut out = BTreeSet::new();
        let mut at = 0;
        self.scan(func, &self.program.functions[func].body, host, &mut at, &mut out);
        out
    }

    fn scan(&self, func: usize, body: &[Inst], host: &Host, at: &mut usize, out: &mut BTreeSet<usize>) {
        for (k, inst) in body.iter().enumerate() {
            if let Some(d) = fresh(inst, host.site) {
                if self.after(func, &body[k + 1..], &mut std::iter::once(d.0).collect()) {
                    out.insert(*at);
                }
            }
            *at += 1;
            for b in blocks(inst) {
                self.scan(func, b, host, at, out);
            }
        }
    }
}

pub fn analyze(program: &Program, host: &Host) -> Analysis {
    let index: BTreeMap<u32, usize> = program.functions.iter().enumerate().map(|(i, f)| (f.id.0, i)).collect();
    let by_id: BTreeMap<u32, &Function> = program.functions.iter().map(|f| (f.id.0, f)).collect();
    // what is entered as a value (a closure, a class value's constructor) or by the runtime (an accessor) hands its
    // result to a caller this pass does not see
    let mut value: BTreeSet<u32> = BTreeSet::new();
    for c in &program.classes {
        value.extend(c.own_methods.iter().filter(|m| !matches!(m.kind, MethodKind::Method)).map(|m| m.func.0));
    }
    for f in &program.functions {
        walk(&f.body, &mut |i| match i {
            Inst::AllocClosure { func, .. } => {
                value.insert(func.0);
            }
            Inst::AllocClassValue { ctor, .. } => {
                value.insert(ctor.0);
            }
            _ => {}
        });
    }
    let open: Vec<bool> = program.functions.iter().map(plain_params).collect();
    let kept = Kept { program, index: &index, open: &open, memo: Default::default() };
    let mut funcs: Vec<Func> = Vec::new();
    let mut picked: Vec<BTreeSet<usize>> = Vec::new();
    let mut safe: Vec<BTreeSet<u32>> = Vec::new();
    for (fi, f) in program.functions.iter().enumerate() {
        let logs = !f.is_async && !f.is_generator && f.name.as_deref() != Some("__module_init");
        // the callbacks: a local with one definition, a closure whose function has at most two parameters of its own
        let mut defs: BTreeMap<u32, u32> = BTreeMap::new();
        let mut closures: BTreeMap<u32, u32> = BTreeMap::new();
        walk(&f.body, &mut |i| {
            if let Some(d) = def(i) {
                *defs.entry(d.0).or_default() += 1;
            }
            if let Inst::AllocClosure { dst, func, .. } = i {
                closures.insert(dst.0, func.0);
            }
        });
        let callbacks: BTreeSet<u32> = closures
            .iter()
            .filter(|(l, g)| {
                defs.get(l) == Some(&1)
                    && by_id.get(g).is_some_and(|g| {
                        plain_params(g) && !g.takes_this && g.params.len() as u32 <= g.capture_count + 2
                    })
            })
            .map(|(l, _)| *l)
            .collect();
        let mut out = Func {
            open: open[fi],
            logs,
            returns_marked: logs && open[fi] && !value.contains(&f.id.0) && (host.direct)(f.id.0),
            params: f.params.iter().map(|p| p.0).collect(),
            copies: vec![],
            calls: vec![],
            returns: vec![],
            seeds: vec![],
        };
        let sure = if logs { kept.sites(fi, host) } else { BTreeSet::new() };
        let mut picks = BTreeSet::new();
        let mut at = 0;
        walk(&f.body, &mut |i| {
            if logs && !sure.contains(&at) {
                if let Some(d) = fresh(i, host.site) {
                    out.seeds.push(d.0);
                    picks.insert(at);
                }
            }
            at += 1;
            match i {
                Inst::Call { .. } => {
                    if let Some(c) = resolved(i, &index, host) {
                        out.calls.push(c);
                    }
                }
                Inst::Return { src: Some(v) } => out.returns.push(v.0),
                _ => {
                    if let Some(d) = def(i) {
                        uses(i, &callbacks, &mut |l, how| {
                            if how == Use::Alias {
                                out.copies.push((l.0, d.0));
                            }
                        });
                    }
                }
            }
        });
        funcs.push(out);
        picked.push(picks);
        safe.push(callbacks);
    }
    // the flow, to its fixed point. (A coroutine's and the initialization's calls are not in it: their results are
    // kept as they arrive, and nothing passes them a marked array.)
    let mut flow: Vec<BTreeSet<u32>> = funcs.iter().map(|f| f.seeds.iter().copied().collect()).collect();
    let mut returning = vec![false; funcs.len()];
    loop {
        let mut changed = false;
        for i in 0..funcs.len() {
            let f = &funcs[i];
            if !f.logs {
                continue;
            }
            loop {
                let n = flow[i].len();
                for (s, d) in &f.copies {
                    if flow[i].contains(s) {
                        flow[i].insert(*d);
                    }
                }
                for c in &f.calls {
                    if let Some(d) = c.dst {
                        if c.targets.iter().any(|t| returning[*t]) {
                            flow[i].insert(d);
                        }
                    }
                }
                if flow[i].len() == n {
                    break;
                }
                changed = true;
            }
            for c in &f.calls {
                let Some(argv) = &c.argv else { continue };
                if !c.targets.iter().all(|t| funcs[*t].open) {
                    continue; // (kept at the call)
                }
                for t in &c.targets {
                    for (k, a) in argv.iter().enumerate() {
                        if flow[i].contains(a) {
                            if let Some(p) = funcs[*t].params.get(k) {
                                changed |= flow[*t].insert(*p);
                            }
                        }
                    }
                }
            }
            if f.returns_marked && !returning[i] && f.returns.iter().any(|r| flow[i].contains(r)) {
                returning[i] = true;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    Analysis { index, funcs, flow, returning, picked, safe_callbacks: safe }
}

/// The class methods and functions a call may enter by a direct entry, whose result nobody keeps.
fn resolved(call: &Inst, index: &BTreeMap<u32, usize>, host: &Host) -> Option<Resolved> {
    let Inst::Call { dst, callee, recv, args, .. } = call else { return None };
    let argv = || Some(recv.iter().chain(args.iter()).map(|a| a.0).collect::<Vec<u32>>());
    let at = |f: u32| *index.get(&f).expect("a callee the program has");
    let dst = dst.map(|d| d.0);
    match callee {
        CalleeRef::Direct { func } => Some(Resolved { targets: vec![at(func.0)], argv: argv(), dst }),
        CalleeRef::Set { funcs } => Some(Resolved { targets: funcs.iter().map(|f| at(f.0)).collect(), argv: argv(), dst }),
        CalleeRef::Method { recv_class, method, recv_stable, .. } => {
            let targets = (host.methods)(recv_class.0, method.0, *recv_stable).into_iter().map(at).collect();
            Some(Resolved { targets, argv: None, dst })
        }
        CalleeRef::Value { .. } | CalleeRef::Unknown => None,
    }
}

/// What the emitter writes around one instruction.
#[derive(Clone, Default, Debug)]
pub struct Hook {
    /// before it: `ts_tr_keep` of these locals
    pub keep: Vec<u32>,
    /// after it: `ts_tr_keep` of this local (a result that comes back marked, in a function that has no log of its own)
    pub keep_result: Option<u32>,
    /// after it: `ts_tr_log` of this local, when the instruction assigned it
    pub log: Option<u32>,
    /// the literal's array is made by `ts_tr_new4` / `ts_tr_new_lit`
    pub site: bool,
    /// before it: `TS_TR_MARK`
    pub mark: bool,
    /// before a `return`: `ts_tr_leave`, with the local returned if that may be marked
    pub release: Option<Option<u32>>,
}

/// Where a function takes its mark: the top of the log it gives back to.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Frame {
    /// It makes no array that could die in it.
    #[default]
    None,
    /// Before the first allocation on a path: a path that makes none pays nothing.
    Late,
    /// At its start (a function with a `try`: a local written after `setjmp` is not to be read after `longjmp`).
    Early,
}

#[derive(Default, Debug)]
pub struct Body {
    hooks: HashMap<usize, Hook>,
    pub frame: Frame,
    /// `ts_tr_leave` where the body ends without a `return`
    pub release_end: bool,
    /// its result may be marked: an entry for calls the program does not resolve keeps it
    pub returning: bool,
    /// the instructions with a keep, and those of them the emitter wrote
    keeps: HashSet<usize>,
    written: HashSet<usize>,
}

impl Analysis {
    /// The hooks of `f`, a function of the program or a copy of one (its wide entry).
    fn body(&self, f: &Function) -> Option<Body> {
        let fi = *self.index.get(&f.id.0)?;
        let (func, flow, returning) = (&self.funcs[fi], &self.flow[fi], self.returning[fi]);
        let mut out = Body { returning, ..Body::default() };
        // the instructions after which this function has an array of its own in the log
        let mut sources: HashSet<usize> = HashSet::new();
        let mut calls = func.calls.iter();
        let mut at = 0;
        walk(&f.body, &mut |i| {
            let addr = i as *const Inst as usize;
            let picked = self.picked[fi].contains(&at);
            at += 1;
            let mut h = Hook::default();
            if picked {
                sources.insert(addr);
                if matches!(i, Inst::AllocArray { .. }) {
                    h.site = true;
                } else if let Some(d) = def(i) {
                    // (an operand that is the result's local too: not logged, see the emitter)
                    let mut reads = false;
                    uses(i, &self.safe_callbacks[fi], &mut |l, _| reads |= l == d);
                    if !reads {
                        h.log = Some(d.0);
                    }
                }
            }
            let mut keep = |l: u32| {
                if flow.contains(&l) && !h.keep.contains(&l) {
                    h.keep.push(l);
                }
            };
            match i {
                Inst::Return { src } => {
                    if let (Some(v), false) = (src, returning) {
                        keep(v.0);
                    }
                }
                Inst::Call { callee: CalleeRef::Direct { .. } | CalleeRef::Set { .. }, .. } => {
                    let c = calls.next().expect("a resolved call");
                    if !c.targets.iter().all(|t| self.funcs[*t].open) || c.targets.is_empty() {
                        c.argv.iter().flatten().for_each(|a| keep(*a));
                    }
                    if c.targets.iter().any(|t| self.returning[*t]) {
                        sources.insert(addr);
                        if !func.logs {
                            h.keep_result = c.dst;
                        }
                    }
                }
                _ => {
                    if let Inst::Call { callee: CalleeRef::Method { .. }, .. } = i {
                        let c = calls.next().expect("a call by name");
                        if c.targets.iter().any(|t| self.returning[*t]) {
                            sources.insert(addr);
                            if !func.logs {
                                h.keep_result = c.dst;
                            }
                        }
                    }
                    uses(i, &self.safe_callbacks[fi], &mut |l, how| {
                        if how == Use::Retain {
                            keep(l.0);
                        }
                    });
                }
            }
            if !h.keep.is_empty() || h.keep_result.is_some() {
                out.keeps.insert(addr);
            }
            if h.site || h.log.is_some() || !h.keep.is_empty() || h.keep_result.is_some() {
                out.hooks.insert(addr, h);
            }
        });
        if func.logs {
            self.frame(f, flow, returning, &sources, &mut out);
        }
        Some(out)
    }

    /// The marks and the releases.
    fn frame(&self, f: &Function, flow: &BTreeSet<u32>, returning: bool, sources: &HashSet<usize>, out: &mut Body) {
        // an array that only leaves by `return` is the caller's to give back: a function all of whose arrays do
        // (`return [a, b]`) needs no mark
        let mut leaves: BTreeSet<u32> = BTreeSet::new();
        if returning {
            let mut other: BTreeSet<u32> = BTreeSet::new();
            let none = BTreeSet::new();
            walk(&f.body, &mut |i| match i {
                Inst::Return { src: Some(v) } => {
                    leaves.insert(v.0);
                }
                Inst::Return { src: None } => {}
                Inst::Call { recv, args, .. } => {
                    other.extend(recv.iter().chain(args.iter()).map(|a| a.0));
                }
                _ => uses(i, &none, &mut |l, _| {
                    other.insert(l.0);
                }),
            });
            leaves.retain(|l| !other.contains(l));
        }
        let mut here: HashSet<usize> = HashSet::new();
        let mut tries = false;
        walk(&f.body, &mut |i| {
            let addr = i as *const Inst as usize;
            if sources.contains(&addr) && !def(i).is_some_and(|d| leaves.contains(&d.0)) {
                here.insert(addr);
            }
            tries |= matches!(i, Inst::TryCatch { .. });
        });
        if here.is_empty() {
            return;
        }
        let state = State { must: tries, may: tries };
        out.frame = if tries { Frame::Early } else { Frame::Late };
        let end = place(&f.body, state, &here, flow, returning, out);
        out.release_end = end.is_some_and(|e| e.may);
    }
}

/// Whether the mark is taken: on every path to here, on some path.
#[derive(Clone, Copy)]
struct State {
    must: bool,
    may: bool,
}

/// Marks before the sources no mark comes before, releases at the returns a mark may come before. The state at the end
/// of `body`, `None` when no path reaches it.
fn place(body: &[Inst], mut at: State, here: &HashSet<usize>, flow: &BTreeSet<u32>, returning: bool, out: &mut Body) -> Option<State> {
    let any = |b: &[Inst]| {
        let mut found = false;
        walk(b, &mut |i| found |= here.contains(&(i as *const Inst as usize)));
        found
    };
    for inst in body {
        let addr = inst as *const Inst as usize;
        if here.contains(&addr) {
            if !at.must {
                out.hooks.entry(addr).or_default().mark = true;
            }
            at = State { must: true, may: true };
        }
        match inst {
            Inst::Return { src } => {
                if at.may {
                    let kept = src.map(|v| v.0).filter(|v| returning && flow.contains(v));
                    out.hooks.entry(addr).or_default().release = Some(kept);
                }
                return None;
            }
            Inst::Throw { .. } | Inst::Break { .. } | Inst::Continue { .. } => return None,
            Inst::If { then_body, else_body, .. } => {
                let t = place(then_body, at, here, flow, returning, out);
                let e = place(else_body, at, here, flow, returning, out);
                at = match (t, e) {
                    (Some(t), Some(e)) => State { must: t.must && e.must, may: t.may || e.may },
                    (Some(one), None) | (None, Some(one)) => one,
                    (None, None) => return None,
                };
            }
            Inst::Loop { cond_body, body: inner, .. } => {
                // (an iteration may come after one that marked; the way out may come before any)
                let may = at.may || any(cond_body) || any(inner);
                let first = place(cond_body, State { must: at.must, may }, here, flow, returning, out);
                if let Some(first) = first {
                    place(inner, State { must: first.must, may }, here, flow, returning, out);
                }
                at = State { must: at.must, may };
            }
            Inst::TryCatch { try_body, catch_body, finally_body, .. } => {
                // (the mark is the function's start's: the state is constant)
                place(try_body, at, here, flow, returning, out);
                place(catch_body, at, here, flow, returning, out);
                place(finally_body, at, here, flow, returning, out);
            }
            _ => {}
        }
    }
    Some(at)
}

thread_local! {
    static ANALYSIS: RefCell<Option<Analysis>> = const { RefCell::new(None) };
    static BODY: RefCell<Option<Body>> = const { RefCell::new(None) };
    /// a body one of whose keeps was not written: the program is emitted again without the pass
    static FAILED: RefCell<Option<String>> = const { RefCell::new(None) };
}

pub fn enabled() -> bool {
    !matches!(std::env::var("TSAOT_TRANSIENT_ARRAYS").as_deref(), Ok("0") | Ok("false") | Ok("no") | Ok("off"))
}

/// The analysis the bodies emitted from now on take their hooks from; `None`: no hooks.
pub fn install(a: Option<Analysis>) {
    FAILED.set(None);
    if let Some(a) = &a {
        if std::env::var("TSAOT_TRANSIENT_LOG").as_deref() == Ok("1") {
            eprintln!(
                "[transient] {} sites and results logged, {} functions return them, {} locals in {} functions may hold one",
                a.picked.iter().map(|p| p.len()).sum::<usize>(),
                a.returning.iter().filter(|r| **r).count(),
                a.flow.iter().map(|f| f.len()).sum::<usize>(),
                a.flow.iter().filter(|f| !f.is_empty()).count()
            );
        }
    }
    ANALYSIS.set(a);
}

/// Ends the pass; what went wrong, if anything did: a use of a marked array the emitter wrote without its hook would be
/// a cell given back under its owner, so the text is not to be used.
pub fn finish() -> Option<String> {
    ANALYSIS.set(None);
    FAILED.take()
}

/// One body being emitted: its hooks are in effect until this value is dropped.
pub struct Emitting {
    name: String,
    /// the frameless helpers' rehearsal writes no body in full
    rehearsal: bool,
}

pub fn enter(f: &Function, rehearsal: bool) -> Emitting {
    let body = ANALYSIS.with_borrow(|a| {
        a.as_ref().map(|a| {
            a.body(f).unwrap_or_else(|| {
                FAILED.with_borrow_mut(|e| *e = Some(format!("fn {} is not the program's", f.id.0)));
                Body::default()
            })
        })
    });
    BODY.set(body);
    Emitting { name: format!("fn {} {}", f.id.0, f.debug_name.clone().or(f.name.clone()).unwrap_or_default()), rehearsal }
}

impl Drop for Emitting {
    fn drop(&mut self) {
        let Some(body) = BODY.take() else { return };
        if self.rehearsal || std::thread::panicking() {
            return;
        }
        let missed = body.keeps.difference(&body.written).count();
        if missed != 0 {
            FAILED.with_borrow_mut(|e| {
                e.get_or_insert_with(|| format!("{}: {} uses written without their hooks", self.name, missed));
            });
        }
    }
}

fn with_body<R>(none: R, f: impl FnOnce(&mut Body) -> R) -> R {
    BODY.with_borrow_mut(|b| match b {
        Some(b) => f(b),
        None => none,
    })
}

/// The hooks of an instruction of the body being emitted.
pub fn hook(inst: &Inst) -> Option<Hook> {
    with_body(None, |b| if b.hooks.is_empty() { None } else { b.hooks.get(&(inst as *const Inst as usize)).cloned() })
}

/// The instruction's keeps are in the text of the body in full.
pub fn written(inst: &Inst) {
    with_body((), |b| {
        b.written.insert(inst as *const Inst as usize);
    })
}

/// The literal's array is made by the log's allocation.
pub fn site(inst: &Inst) -> bool {
    with_body(false, |b| b.hooks.get(&(inst as *const Inst as usize)).is_some_and(|h| h.site))
}

/// An entry of numbers, which declares no mark, has a body that needs one.
pub fn frameless(name: &str) {
    if frame() != Frame::None {
        FAILED.with_borrow_mut(|e| *e = Some(format!("{name}: an entry of numbers makes arrays")));
    }
}

pub fn frame() -> Frame {
    with_body(Frame::None, |b| b.frame)
}

pub fn release_end() -> bool {
    with_body(false, |b| b.release_end)
}

pub fn returning() -> bool {
    with_body(false, |b| b.returning)
}

/// The instruction has a hook the frameless entry of a function does not write: it leaves to the body in full. (Marks
/// and releases are the full body's own: the entry has made no array.)
pub fn leaves_entry(inst: &Inst) -> bool {
    hook(inst).is_some_and(|h| h.site || h.log.is_some() || h.keep_result.is_some() || !h.keep.is_empty())
}

/// Whether the body writes a header or the log: it is no `pure` function.
pub fn writes() -> bool {
    with_body(false, |b| b.frame != Frame::None || !b.hooks.is_empty())
}

/// `tsaot <program.json> transient`: what the pass picks and what keeps it, for a measurement.
pub fn report(program: &Program, strat: &BTreeMap<u32, AllocStrategy>) {
    let mut by_name: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for m in program.classes.iter().flat_map(|c| &c.own_methods) {
        by_name.entry(m.name.0).or_default().push(m.func.0);
    }
    let young = |s: SiteId| !matches!(strat.get(&s.0), Some(AllocStrategy::Stack | AllocStrategy::PretenuredHeap));
    let host = Host { site: &young, direct: &|_| true, methods: &|_, m, _| by_name.get(&m).cloned().unwrap_or_default() };
    let a = analyze(program, &host);
    let (mut sites, mut picked, mut results, mut keeps) = (0, 0, 0, BTreeMap::<String, usize>::new());
    for (fi, f) in program.functions.iter().enumerate() {
        let name = f.debug_name.clone().or(f.name.clone()).unwrap_or_default();
        let mut at = 0;
        let body = a.body(f).expect("a function of the program");
        walk(&f.body, &mut |i| {
            let here = a.picked[fi].contains(&at);
            at += 1;
            if let Inst::AllocArray { site, .. } = i {
                sites += 1;
                picked += here as usize;
                println!("site {} {} fn{} {}", site.0, if here { "log" } else { "-" }, f.id.0, name);
            } else if here {
                results += 1;
            }
            for l in body.hooks.get(&(i as *const Inst as usize)).iter().flat_map(|h| &h.keep) {
                let kind = format!("{i:?}");
                let kind = kind.split([' ', '{']).next().unwrap_or("").to_string();
                let kind = match i {
                    Inst::CallBuiltin { builtin, .. } | Inst::CallBuiltinStatic { builtin, .. } => format!("{kind} {}", base_name(builtin)),
                    Inst::BinOp { op, .. } | Inst::UnOp { op, .. } => format!("{kind} {op}"),
                    Inst::Call { callee, .. } => format!(
                        "{kind} {}",
                        match callee {
                            CalleeRef::Value { .. } => "value",
                            CalleeRef::Method { .. } => "method",
                            CalleeRef::Unknown => "unknown",
                            _ => "resolved",
                        }
                    ),
                    _ => kind,
                };
                println!("keep fn{} {} l{} {}", f.id.0, name, l, kind);
                *keeps.entry(kind).or_default() += 1;
            }
        });
    }
    println!(
        "{sites} literal sites, {picked} logged; {results} builtin results logged; {} functions return them; {} locals in {} functions",
        a.returning.iter().filter(|r| **r).count(),
        a.flow.iter().map(|f| f.len()).sum::<usize>(),
        a.flow.iter().filter(|f| !f.is_empty()).count()
    );
    let mut k: Vec<_> = keeps.into_iter().collect();
    k.sort_by_key(|x| std::cmp::Reverse(x.1));
    for (kind, n) in k {
        println!("{n:6} keeps before {kind}");
    }
}
