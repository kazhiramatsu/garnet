//! Devirtualization pass — runs BEFORE escape analysis.
//!
//! It rewrites every `CalleeRef::Method { recv_class, method, recv_stable }` into
//! the resolution the existing analyzer already understands:
//!     Direct{func}  — one reachable impl (CHA refined by RTA)
//!     Set{funcs}    — several reachable impls (polymorphic; vtable in codegen)
//!     Unknown       — open/unstable receiver (dynamic dispatch in codegen)
//! so the escape analyzer needs no changes. It also returns a per-call-site
//! `Dispatch` (Direct / Virtual{slot} / Dynamic) for codegen.
//!
//! Soundness guards mirror class_extract.ts: a receiver reached via `any`/cast
//! (`recv_stable=false`), an unstable receiver class, or any unstable candidate
//! in the closed-world subtree forces Dynamic / Unknown.

use std::collections::{BTreeMap, BTreeSet};

use crate::escape_ir::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Dispatch {
    Direct(FunctionId),
    Virtual { slot: usize, name: Name },
    Dynamic,
}

#[derive(Debug, Clone)]
pub struct SiteDispatch {
    pub function: FunctionId, // which IR function the call is in
    pub index: usize,         // instruction index within that function's body
    pub dispatch: Dispatch,
}

pub struct ClassTable {
    by_id: BTreeMap<u32, ClassDef>,
}

impl ClassTable {
    pub fn new(classes: &[ClassDef]) -> Self {
        ClassTable {
            by_id: classes.iter().map(|c| (c.id.0, c.clone())).collect(),
        }
    }
    fn get(&self, c: ClassId) -> Option<&ClassDef> {
        self.by_id.get(&c.0)
    }
    fn chain_up(&self, c: ClassId) -> Vec<ClassId> {
        let mut v = Vec::new();
        let mut cur = Some(c);
        while let Some(id) = cur {
            v.push(id);
            cur = self.get(id).and_then(|c| c.parent);
        }
        v
    }
    fn chain_down(&self, c: ClassId) -> Vec<ClassId> {
        let mut v = self.chain_up(c);
        v.reverse();
        v
    }
    fn subclasses(&self, c: ClassId) -> BTreeSet<ClassId> {
        self.by_id
            .keys()
            .map(|k| ClassId(*k))
            .filter(|&k| self.chain_up(k).contains(&c))
            .collect()
    }
    fn resolve(&self, c: ClassId, name: Name) -> Option<FunctionId> {
        for id in self.chain_up(c) {
            if let Some(cls) = self.get(id) {
                if let Some(m) = cls.own_methods.iter().find(|m| m.name == name) {
                    return Some(m.func);
                }
            }
        }
        None
    }
    fn vtable(&self, c: ClassId) -> Vec<(Name, FunctionId)> {
        let mut name_to_slot: BTreeMap<u32, usize> = BTreeMap::new();
        let mut slots: Vec<(Name, FunctionId)> = Vec::new();
        for id in self.chain_down(c) {
            if let Some(cls) = self.get(id) {
                for m in &cls.own_methods {
                    if m.kind != MethodKind::Method
                        && m.kind != MethodKind::Getter
                        && m.kind != MethodKind::Setter
                    {
                        continue;
                    }
                    match name_to_slot.get(&m.name.0) {
                        Some(&slot) => slots[slot] = (m.name, m.func),
                        None => {
                            name_to_slot.insert(m.name.0, slots.len());
                            slots.push((m.name, m.func));
                        }
                    }
                }
            }
        }
        slots
    }
    fn slot_of(&self, c: ClassId, name: Name) -> Option<usize> {
        self.vtable(c).iter().position(|(n, _)| n.0 == name.0)
    }
    /// Public view of the vtable for codegen (slot order = (name, func)).
    pub fn vtable_names(&self, c: ClassId) -> Vec<(Name, FunctionId)> {
        self.vtable(c)
    }

    /// Core decision used by both IR rewriting and codegen dispatch.
    pub fn devirtualize(
        &self,
        recv_class: ClassId,
        method: Name,
        recv_stable: bool,
        use_rta: bool,
    ) -> Dispatch {
        // Guard 1: receiver not trustworthy as this class, or class unstable.
        let stable_self = self.get(recv_class).map(|c| c.stable).unwrap_or(false);
        if !recv_stable || !stable_self {
            return Dispatch::Dynamic;
        }
        // Closed-world candidate subtree, optionally restricted by RTA.
        let mut candidates: Vec<ClassId> = self
            .subclasses(recv_class)
            .into_iter()
            .filter(|&c| !use_rta || self.get(c).map(|c| c.instantiated).unwrap_or(false))
            .collect();
        if candidates.is_empty() {
            candidates.push(recv_class);
        }
        // Guard 2: any unstable candidate in the subtree -> dynamic.
        if candidates
            .iter()
            .any(|&c| !self.get(c).map(|c| c.stable).unwrap_or(false))
        {
            return Dispatch::Dynamic;
        }
        let impls: BTreeSet<u32> = candidates
            .iter()
            .filter_map(|&c| self.resolve(c, method))
            .map(|f| f.0)
            .collect();
        match impls.len() {
            0 => Dispatch::Dynamic,
            1 => Dispatch::Direct(FunctionId(*impls.iter().next().unwrap())),
            _ => match self.slot_of(recv_class, method) {
                Some(slot) => Dispatch::Virtual { slot, name: method },
                None => Dispatch::Dynamic,
            },
        }
    }

    /// The set of concrete implementations (for building CalleeRef::Set).
    fn impls(&self, recv_class: ClassId, method: Name, use_rta: bool) -> Vec<FunctionId> {
        let mut cands: Vec<ClassId> = self
            .subclasses(recv_class)
            .into_iter()
            .filter(|&c| !use_rta || self.get(c).map(|c| c.instantiated).unwrap_or(false))
            .collect();
        if cands.is_empty() {
            cands.push(recv_class);
        }
        let set: BTreeSet<u32> = cands
            .iter()
            .filter_map(|&c| self.resolve(c, method))
            .map(|f| f.0)
            .collect();
        set.into_iter().map(FunctionId).collect()
    }
}

// (method, its clone, the class its `this.m()` calls were resolved from): read by the emitter, which gives the method's
// generic entry a test of `this` that sends a foreign one to the clone.
thread_local! {
    static BORROW_CLONES: std::cell::RefCell<Vec<(u32, u32, u32)>> = std::cell::RefCell::new(Vec::new());
}

/// The methods whose `this.m()` calls this pass resolved statically, each with its clone, and the class.
pub fn borrow_clones() -> Vec<(u32, u32, u32)> {
    BORROW_CLONES.with(|b| b.borrow().clone())
}

fn borrowed_this_enabled() -> bool {
    !matches!(std::env::var("TSAOT_BORROWED_THIS").as_deref(), Ok("0") | Ok("false") | Ok("no") | Ok("off"))
}

/// What holds the receiver of a method in one function: locals, and the cells through which the functions written inside
/// it see it.
#[derive(Clone, Default)]
struct ThisHolders {
    locals: BTreeSet<u32>,
    cells: BTreeSet<u32>,
}

/// The locals and cells of `f` that hold the receiver and nothing else, `from` the ones known at its entry.
fn this_holders(f: &Function, from: ThisHolders, value: Option<u32>) -> ThisHolders {
    let mut flat = Vec::new();
    flatten_insts(&f.body, &mut flat);
    let params: BTreeSet<u32> = f.params.iter().map(|p| p.0).collect();
    let mut defs: BTreeMap<u32, Vec<&Inst>> = BTreeMap::new();
    let mut stores: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for inst in &flat {
        if let Some(d) = crate::string_plan::inst_def_local(inst) {
            defs.entry(d).or_default().push(inst);
        }
        if let Inst::StoreField { obj, field, src, .. } = inst {
            if Some(field.0) == value {
                stores.entry(obj.0).or_default().push(src.0);
            }
        }
    }
    let mut held = from;
    loop {
        let before = held.locals.len() + held.cells.len();
        for (d, made) in &defs {
            if params.contains(d) {
                continue;
            }
            if made.iter().all(|i| match i {
                Inst::Copy { src, .. } => held.locals.contains(&src.0),
                Inst::LoadField { obj, field, .. } => Some(field.0) == value && held.cells.contains(&obj.0),
                _ => false,
            }) {
                held.locals.insert(*d);
            }
            if matches!(made.as_slice(), [Inst::AllocObject { .. }])
                && stores.get(d).is_some_and(|v| v.iter().all(|x| held.locals.contains(x)))
            {
                held.cells.insert(*d);
            }
        }
        if before == held.locals.len() + held.cells.len() {
            return held;
        }
    }
}

/// The functions made while a method with a foreign receiver runs: the method's clone and the clones of the functions
/// written inside it that call the receiver's methods.
struct ForeignClones<'a> {
    program: &'a Program,
    table: &'a ClassTable,
    use_rta: bool,
    value: Option<u32>,
    clones: Vec<Function>,
    made: BTreeMap<(u32, Vec<u32>), Option<(u32, u32)>>,
}

impl ForeignClones<'_> {
    /// The clone of `f` whose calls on the receiver dispatch by name, and the class they were resolved from. None where
    /// neither `f` nor a function inside it has such a call.
    fn of(&mut self, f: &Function, from: ThisHolders) -> Option<(u32, u32)> {
        let key = (f.id.0, from.locals.iter().chain(from.cells.iter()).copied().collect::<Vec<u32>>());
        if let Some(done) = self.made.get(&key) {
            return *done;
        }
        self.made.insert(key.clone(), None);
        let held = this_holders(f, from, self.value);
        let mut flat = Vec::new();
        flatten_insts(&f.body, &mut flat);
        let mut class = flat.iter().find_map(|inst| self.direct_class(inst, &held));
        let mut inner: BTreeMap<u32, u32> = BTreeMap::new();
        for inst in &flat {
            let Inst::AllocClosure { dst, func, captures, .. } = inst else { continue };
            let Some(g) = self.program.functions.get(func.0 as usize) else { continue };
            let cells: BTreeSet<u32> =
                captures.iter().zip(&g.params).filter(|(c, _)| held.cells.contains(&c.cell.0)).map(|(_, p)| p.0).collect();
            if cells.is_empty() {
                continue;
            }
            if let Some((clone, of)) = self.of(g, ThisHolders { locals: BTreeSet::new(), cells }) {
                inner.insert(dst.0, clone);
                class = class.or(Some(of));
            }
        }
        let class = class?;
        // function ids are the indices of the functions: a clone takes the next one
        let id = (self.program.functions.len() + self.clones.len()) as u32;
        let mut g = f.clone();
        g.id = FunctionId(id);
        g.is_exported = false;
        receiver_by_name(&mut g.body, &held, &inner);
        self.clones.push(g);
        self.made.insert(key, Some((id, class)));
        Some((id, class))
    }

    /// The class of a call on the receiver that the table resolves to one function.
    fn direct_class(&self, inst: &Inst, held: &ThisHolders) -> Option<u32> {
        let Inst::Call { callee: CalleeRef::Method { recv_class, method, recv_stable, .. }, recv: Some(r), .. } = inst else { return None };
        if !held.locals.contains(&r.0) {
            return None;
        }
        let direct = match self.table.devirtualize(*recv_class, *method, *recv_stable, self.use_rta) {
            Dispatch::Direct(_) => true,
            Dispatch::Virtual { .. } => self.table.impls(*recv_class, *method, self.use_rta).len() == 1,
            Dispatch::Dynamic => false,
        };
        direct.then_some(recv_class.0)
    }
}

/// Every call on the receiver dispatches by name, and the functions inside are their own clones.
fn receiver_by_name(body: &mut [Inst], held: &ThisHolders, inner: &BTreeMap<u32, u32>) {
    for inst in body {
        match inst {
            Inst::Call { callee: CalleeRef::Method { recv_stable, .. }, recv: Some(r), .. } if held.locals.contains(&r.0) => *recv_stable = false,
            Inst::AllocClosure { dst, func, .. } => {
                if let Some(clone) = inner.get(&dst.0) {
                    *func = FunctionId(*clone);
                }
            }
            Inst::Loop { cond_body, body, .. } => {
                receiver_by_name(cond_body, held, inner);
                receiver_by_name(body, held, inner);
            }
            Inst::If { then_body, else_body, .. } => {
                receiver_by_name(then_body, held, inner);
                receiver_by_name(else_body, held, inner);
            }
            Inst::TryCatch { try_body, catch_body, finally_body, .. } => {
                receiver_by_name(try_body, held, inner);
                receiver_by_name(catch_body, held, inner);
                receiver_by_name(finally_body, held, inner);
            }
            _ => {}
        }
    }
}

/// A method run with a `this` of another class or of none (`D.prototype.d.call(x)`, a method value, a graft) must not take
/// the calls on `this` this pass resolves from its own class's hierarchy (docs/foreign_receivers_design.md, "Direct calls
/// on a borrowed `this`"). In a program that can borrow (an open one, docs/closed_receivers_design.md), each method with
/// such a call, in it or in a function written inside it, gets a clone whose calls on `this` dispatch by name; the
/// emitter's generic entry of the method, the one a borrow reaches, sends a foreign `this` there. The method itself is left
/// as it is: its direct calls stay direct and inlinable, nothing is added inside it. TSAOT_BORROWED_THIS=0: none.
fn clone_borrowable_methods(program: &mut Program, table: &ClassTable, use_rta: bool) -> Vec<(u32, u32, u32)> {
    let mut records = Vec::new();
    if program.closed_receivers.closed || !borrowed_this_enabled() {
        return records;
    }
    // function ids are the indices of the functions (the emitter's FN_TABLE)
    if program.functions.iter().enumerate().any(|(i, f)| f.id.0 as usize != i) {
        return records;
    }
    let value = program.fields.iter().find(|f| f.name.as_deref() == Some("__value")).map(|f| f.id.0);
    let mut foreign = ForeignClones { program, table, use_rta, value, clones: Vec::new(), made: BTreeMap::new() };
    for f in &program.functions {
        let Some(this) = f.params.get(f.capture_count as usize).filter(|_| f.takes_this) else { continue };
        if let Some((clone, class)) = foreign.of(f, ThisHolders { locals: BTreeSet::from([this.0]), cells: BTreeSet::new() }) {
            records.push((f.id.0, clone, class));
        }
    }
    let clones = foreign.clones;
    // (an inner function's clone belongs to the module of the function it was made from, as every clone does)
    let of: BTreeMap<u32, u32> = foreign.made.iter().filter_map(|((f, _), made)| made.map(|(clone, _)| (clone, *f))).collect();
    for (clone, f) in of {
        if let Some(module) = program.function_modules.get(&f).copied() {
            program.function_modules.insert(clone, module);
        }
    }
    program.functions.extend(clones);
    records
}

/// Rewrite all Method callees in place; return the per-site Dispatch for codegen.
pub fn run_devirt(program: &mut Program, use_rta: bool) -> Vec<SiteDispatch> {
    let table = ClassTable::new(&program.classes);
    let records = clone_borrowable_methods(program, &table, use_rta);
    BORROW_CLONES.with(|b| *b.borrow_mut() = records);
    let mut out = Vec::new();
    for f in &mut program.functions {
        let fid = f.id;
        // Locals that may hold a polymorphic-class instance (a `cond ? A : B` value
        // whose static type collapsed to one member): their static class is
        // untrustworthy, so any method call reaching them must dispatch dynamically.
        let tainted = compute_poly_taint(f);
        rewrite_body(&mut f.body, fid, &table, use_rta, &tainted, &mut out);
    }
    out
}

// --------------------------- polymorphic-class taint -------------------------
//
// A `new K()` where K is `cond ? A : B` and A,B are STRUCTURALLY IDENTICAL collapses
// (in TS) to a single static type, so the result local would be devirtualized as that
// one class — wrong when the runtime object is the other member (their methods may
// differ even though their field LAYOUTS are identical). The exporter marks such sites
// `NewDynamic { poly: true }`. We taint the dst and everything it flows to within the
// function (Copy / ConstructResult), force Dynamic dispatch on any method call whose
// receiver is tainted, and LOUD-FAIL the compile if a tainted value escapes the
// function's tracked dataflow (passed to a call, returned, thrown, stored into a
// container/global/closure, …) — where a downstream Direct devirtualization could
// silently miscompile. Field READS off a tainted object are sound (the colliding
// classes share a layout), so they don't taint or escape. (v1: intra-procedural, no
// container/interproc tracking — escapes loud-fail instead.)

/// Flatten all instructions (recursing into Loop/If/TryCatch bodies) into a ref list.
fn flatten_insts<'a>(body: &'a [Inst], out: &mut Vec<&'a Inst>) {
    for inst in body {
        out.push(inst);
        match inst {
            Inst::Loop {
                cond_body, body, ..
            } => {
                flatten_insts(cond_body, out);
                flatten_insts(body, out);
            }
            Inst::If {
                then_body,
                else_body,
                ..
            } => {
                flatten_insts(then_body, out);
                flatten_insts(else_body, out);
            }
            Inst::TryCatch {
                try_body,
                catch_body,
                finally_body,
                ..
            } => {
                flatten_insts(try_body, out);
                flatten_insts(catch_body, out);
                flatten_insts(finally_body, out);
            }
            _ => {}
        }
    }
}

/// Locals at which a tainted value would ESCAPE this function's tracked dataflow (so a
/// downstream Direct devirtualization could miscompile). Exhaustive match: the Rust
/// compiler forces every Inst variant to be classified, so a newly-added variant is a
/// compile error rather than a silent unsound hole. Positions that are SOUND for a
/// polymorphic object (a Method-call receiver — forced Dynamic below; read-only loads,
/// which yield field values not the object and whose layout is shared; primitive ops;
/// console.log; propagation via Copy/ConstructResult) contribute no escape locals.
fn escape_locals(inst: &Inst) -> Vec<u32> {
    match inst {
        // --- propagation (handled in the fixpoint, not escapes) ---
        Inst::Copy { .. } | Inst::ConstructResult { .. } => vec![],
        // --- the seeding construction (dst seeded; callee/args may escape) ---
        Inst::NewDynamic { callee, args, .. } => {
            let mut v = vec![callee.0];
            v.extend(args.iter().map(|a| a.0));
            v
        }
        // --- calls: a Method receiver is forced Dynamic (sound), so recv is NOT an
        //     escape; all arguments DO escape. Non-Method callees (Direct ctor calls,
        //     closure Value calls, Unknown) can devirt/route on recv, so recv escapes. ---
        Inst::Call {
            callee, recv, args, ..
        } => {
            let mut v: Vec<u32> = args.iter().map(|a| a.0).collect();
            match callee {
                CalleeRef::Method { .. } => {}
                CalleeRef::Value { local } => {
                    v.push(local.0);
                    if let Some(r) = recv {
                        v.push(r.0);
                    }
                }
                _ => {
                    if let Some(r) = recv {
                        v.push(r.0);
                    }
                }
            }
            v
        }
        Inst::CallSpread {
            callee,
            recv,
            arg_specs,
            ..
        } => {
            let mut v: Vec<u32> = arg_specs
                .iter()
                .map(|a| match a {
                    ArgSpec::Single { local } => local.0,
                    ArgSpec::Spread { local } => local.0,
                })
                .collect();
            match callee {
                CalleeRef::Method { .. } => {}
                CalleeRef::Value { local } => {
                    v.push(local.0);
                    if let Some(r) = recv {
                        v.push(r.0);
                    }
                }
                _ => {
                    if let Some(r) = recv {
                        v.push(r.0);
                    }
                }
            }
            v
        }
        Inst::CallBuiltin { recv, args, .. } => {
            let mut v = vec![recv.0];
            v.extend(args.iter().map(|a| a.0));
            v
        }
        // `x instanceof C` lowers to a runtime proto-walk identity check that only
        // READS the object (returns a bool) — it never stores or devirtualizes it, so
        // a polymorphic object is sound here. All other static builtins might route the
        // object somewhere user code later devirtualizes (array.push into a typed array,
        // …), so their args escape. (`instanceof.hook` passes the object to a user
        // [Symbol.hasInstance] method, so it is NOT whitelisted.)
        Inst::CallBuiltinStatic { builtin, args, .. } => {
            // (`instanceof.class:C` reads the object's prototype too, and
            // `binding.check:C` only tests the class value it is given)
            if builtin == "instanceof"
                || builtin == "instanceof.dyn"
                || builtin.starts_with("instanceof.class:")
                || builtin.starts_with("binding.check:")
                || builtin.starts_with("tdz.check:")
            {
                vec![]
            } else {
                args.iter().map(|a| a.0).collect()
            }
        }
        // --- stores into containers / globals / proto: src (the value) escapes ---
        Inst::StoreField { src, .. }
        | Inst::StoreElem { src, .. }
        | Inst::StoreIndex { src, .. }
        | Inst::StoreFieldDynamic { src, .. }
        | Inst::StoreGlobal { src, .. }
        | Inst::ArrayPush { src, .. }
        | Inst::ArrayPushAll { src, .. }
        | Inst::StoreProtoMethod { src, .. }
        | Inst::StoreMethod { src, .. } => vec![src.0],
        // --- captured into a closure / class value: every captured cell escapes ---
        Inst::AllocClosure { captures, .. } | Inst::AllocClassValue { captures, .. } => {
            captures.iter().map(|c| c.cell.0).collect()
        }
        // --- returned / thrown / suspended / proto-mutated: escapes ---
        Inst::Return { src } => src.iter().map(|s| s.0).collect(),
        Inst::Throw { src } => vec![src.0],
        Inst::Yield { operand, .. } | Inst::Await { operand, .. } => vec![operand.0],
        Inst::SetProto { obj, proto, .. } => vec![obj.0, proto.0],
        Inst::LoadMethodValue { recv, .. } => vec![recv.0],
        // --- sound read-only / value-producing / control ops: no escape. The loaded
        //     dst is a field/length/primitive (never the object; colliding classes
        //     share a layout), and console.log / typeof / delete use the runtime
        //     value dynamically. ---
        Inst::AllocObject { .. }
        | Inst::AllocArray { .. }
        | Inst::LoadBuiltinFn { .. }
        | Inst::LoadField { .. }
        | Inst::LoadElem { .. }
        | Inst::LoadIndex { .. }
        | Inst::LoadFieldDynamic { .. }
        | Inst::LoadGlobal { .. }
        | Inst::Const { .. }
        | Inst::BinOp { .. }
        | Inst::UnOp { .. }
        | Inst::ArrayLen { .. }
        | Inst::StringLen { .. }
        | Inst::GenericLen { .. }
        | Inst::HasField { .. }
        | Inst::HasFieldDynamic { .. }
        | Inst::DeleteField { .. }
        | Inst::ArraySlice { .. }
        | Inst::ObjectRest { .. }
        | Inst::ObjectCopyProps { .. }
        | Inst::GetProto { .. }
        | Inst::LoadClassProto { .. }
        | Inst::NewMap { .. }
        | Inst::NewSet { .. }
        | Inst::Print { .. }
        | Inst::Break { .. }
        | Inst::Continue { .. }
        | Inst::Loop { .. }
        | Inst::If { .. }
        | Inst::TryCatch { .. } => vec![],
    }
}

/// Compute the set of poly-tainted locals for a function (see module note above).
/// LOUD-FAILS (exits) if a tainted value escapes — never silently miscompiles.
fn compute_poly_taint(f: &Function) -> BTreeSet<u32> {
    let mut insts: Vec<&Inst> = Vec::new();
    flatten_insts(&f.body, &mut insts);
    let mut tainted: BTreeSet<u32> = BTreeSet::new();
    // seed
    for inst in &insts {
        if let Inst::NewDynamic {
            dst, poly: true, ..
        } = inst
        {
            tainted.insert(dst.0);
        }
    }
    if tainted.is_empty() {
        return tainted;
    }
    // fixpoint propagation over scalar aliasing (flow-insensitive over-approximation)
    loop {
        let mut changed = false;
        for inst in &insts {
            match inst {
                // a Copy aliases both ways: dst==src at runtime, and devirt may resolve
                // recv_class off either name, so taint must cover both.
                Inst::Copy { dst, src } => {
                    if tainted.contains(&src.0) && tainted.insert(dst.0) {
                        changed = true;
                    }
                    if tainted.contains(&dst.0) && tainted.insert(src.0) {
                        changed = true;
                    }
                }
                // dst = (ret is object ? ret : inst): dst aliases whichever, so taint
                // dst if either source is tainted.
                Inst::ConstructResult { dst, inst: i, ret } => {
                    if (tainted.contains(&i.0) || tainted.contains(&ret.0)) && tainted.insert(dst.0)
                    {
                        changed = true;
                    }
                }
                _ => {}
            }
        }
        if !changed {
            break;
        }
    }
    // escape check (after convergence): any tainted value reaching an escape position
    // could be Direct-devirtualized downstream -> loud-fail instead of miscompiling.
    for inst in &insts {
        for l in escape_locals(inst) {
            if tainted.contains(&l) {
                eprintln!(
                    "tsaot: unsupported: a polymorphic class value (new of `cond ? A : B` where A and B are structurally identical) escapes its constructing function (passed to a call, returned, thrown, stored, or captured). Only intra-function use (assign + method/field access) is supported; give the classes distinct shapes, or keep the instance local."
                );
                std::process::exit(1);
            }
        }
    }
    tainted
}

fn rewrite_body(
    body: &mut [Inst],
    fid: FunctionId,
    table: &ClassTable,
    use_rta: bool,
    tainted: &BTreeSet<u32>,
    out: &mut Vec<SiteDispatch>,
) {
    for (idx, inst) in body.iter_mut().enumerate() {
        match inst {
            Inst::Call { callee, recv, receiver, .. } => {
                if let CalleeRef::Method {
                    recv_class,
                    method,
                    recv_stable,
                    method_field,
                } = callee.clone()
                {
                    // A tainted (polymorphic-class) receiver's static class is
                    // untrustworthy -> force Dynamic (the actual class's prototype
                    // resolves the method at runtime), ignoring recv_class.
                    let recv_tainted = recv.map_or(false, |r| tainted.contains(&r.0));
                    let disp = if recv_tainted {
                        Dispatch::Dynamic
                    } else {
                        table.devirtualize(recv_class, method, recv_stable, use_rta)
                    };
                    *receiver = Some(ResolvedReceiver { class: recv_class, method, field: method_field });
                    *callee = match &disp {
                        Dispatch::Direct(func) => CalleeRef::Direct { func: *func },
                        Dispatch::Virtual { .. } => {
                            let funcs = table.impls(recv_class, method, use_rta);
                            if funcs.len() == 1 {
                                CalleeRef::Direct { func: funcs[0] }
                            } else if funcs.is_empty() {
                                CalleeRef::Unknown
                            }
                            // Multiple concrete implementations (genuine polymorphism,
                            // e.g. `const s: Shape = ...; s.area()` where several
                            // subclasses override `area`). Keep a dynamic Method
                            // callee so codegen dispatches through the receiver's
                            // actual prototype at runtime (each instance's prototype
                            // holds its own override). A CalleeRef::Set would only
                            // pick funcs.first() — wrong for mixed-type collections.
                            else {
                                CalleeRef::Method {
                                    recv_class,
                                    method,
                                    recv_stable,
                                    method_field,
                                }
                            }
                        }
                        // Keep the method name so codegen can do a faithful
                        // prototype-chain lookup on the dynamic path. Only a truly
                        // unresolvable callee becomes Unknown.
                        Dispatch::Dynamic => CalleeRef::Method {
                            recv_class,
                            method,
                            recv_stable,
                            method_field,
                        },
                    };
                    out.push(SiteDispatch {
                        function: fid,
                        index: idx,
                        dispatch: disp,
                    });
                }
            }
            Inst::Loop {
                cond_body, body, ..
            } => {
                rewrite_body(cond_body, fid, table, use_rta, tainted, out);
                rewrite_body(body, fid, table, use_rta, tainted, out);
            }
            Inst::If {
                then_body,
                else_body,
                ..
            } => {
                rewrite_body(then_body, fid, table, use_rta, tainted, out);
                rewrite_body(else_body, fid, table, use_rta, tainted, out);
            }
            Inst::TryCatch {
                try_body,
                catch_body,
                finally_body,
                ..
            } => {
                rewrite_body(try_body, fid, table, use_rta, tainted, out);
                rewrite_body(catch_body, fid, table, use_rta, tainted, out);
                rewrite_body(finally_body, fid, table, use_rta, tainted, out);
            }
            _ => {}
        }
    }
}
