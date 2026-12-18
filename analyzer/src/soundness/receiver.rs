//! Whole-program receiver and constructor soundness checkers.
//!
//! Provides three orthogonal, 100% general soundness proofs:
//! 1. [`first_stored_fields`] via [`CtorSummary`] — proves which own fields are
//!    definitely initialized before any read or escape of `this`, scanning across
//!    non-escaping `super()` / helper calls and conditional early `return;`.
//! 2. [`compute_safe_subclasses`] — S2 whole-program receiver-class provenance
//!    proof certifying subclass hierarchies where every unguarded `local_class`
//!    receiver below the root genuinely holds an instance of its declared subtree
//!    (or `null`/`undefined`), rejecting downcasts, covariant array aliases,
//!    bivariant overrides, and dynamic loads.
//! 3. [`is_range_mu_safe_field_name`] / [`range_mu_candidate_fields`] — certifies
//!    fields whose `HintGuard::Range` loads soundly yield object-or-undefined
//!    (`mu`) on both the fast struct path and the fallback lookup path.

use crate::escape_ir::{CalleeRef, ConstVal, Function, Inst};
use crate::soundness::world::{
    any_used_local_shallow, collect_block_defs, flatten_inst, inst_def_local, this_local_of,
    this_param, WorldAudit,
};
use std::collections::{BTreeMap, BTreeSet};

// ---------------------------------------------------------------------------
// 1. Constructor first-store summary (`CtorSummary` + `first_stored_fields`)
// ---------------------------------------------------------------------------

/// Interprocedural initialization summary for a constructor or `this`-helper.
#[derive(Debug, Clone, Default)]
pub struct CtorSummary {
    /// Fields definitely stored on `this` before any read or escape on every
    /// normal exit path.
    pub done: BTreeSet<u32>,
    /// Fields that may be read on `this` before being stored along some path.
    pub read_early: BTreeSet<u32>,
    /// True if `this` may escape, be exposed via an opaque call/virtual dispatch,
    /// or be overridden by an explicit non-undefined `return val;`.
    pub escaped: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ScanOutcome {
    FellThrough,
    Returned,
    Threw,
    Escaped,
}

struct FirstStores<'a, F> {
    world: &'a WorldAudit<'a>,
    has_own_slot: F,
    memo: BTreeMap<(u32, u32), CtorSummary>,
    active: BTreeSet<(u32, u32)>,
}

impl<'a, F> FirstStores<'a, F>
where
    F: Fn(u32, u32) -> bool,
{
    fn of_call(&mut self, func: u32, class: u32) -> CtorSummary {
        let key = (func, class);
        if let Some(r) = self.memo.get(&key) {
            return r.clone();
        }
        let Some(&f) = self.world.funcs.get(&func) else {
            return CtorSummary { done: BTreeSet::new(), read_early: BTreeSet::new(), escaped: true };
        };
        if !f.takes_this || f.is_async || f.is_generator || !self.active.insert(key) {
            return CtorSummary { done: BTreeSet::new(), read_early: BTreeSet::new(), escaped: true };
        }
        let summary = match this_param(f) {
            Some(this) => self.scan_fn(f, this.0, class),
            None => CtorSummary { done: BTreeSet::new(), read_early: BTreeSet::new(), escaped: true },
        };
        self.active.remove(&key);
        self.memo.insert(key, summary.clone());
        summary
    }

    fn scan_fn(&mut self, f: &'a Function, inst: u32, class: u32) -> CtorSummary {
        let mut done: BTreeSet<u32> = BTreeSet::new();
        let mut read_early: BTreeSet<u32> = BTreeSet::new();
        let mut exit_done: Option<BTreeSet<u32>> = None;
        let mut undef_locals: BTreeSet<u32> = BTreeSet::new();
        let outcome = self.scan_into(
            &f.body,
            inst,
            class,
            true,
            &mut done,
            &mut read_early,
            &mut exit_done,
            &mut undef_locals,
        );
        match outcome {
            ScanOutcome::FellThrough => {
                intersect_exit(&mut exit_done, &done);
                let mut final_done = exit_done.unwrap_or_default();
                final_done.retain(|x| !read_early.contains(x));
                CtorSummary { done: final_done, read_early, escaped: false }
            }
            ScanOutcome::Returned => {
                let mut final_done = exit_done.unwrap_or_default();
                final_done.retain(|x| !read_early.contains(x));
                CtorSummary { done: final_done, read_early, escaped: false }
            }
            ScanOutcome::Threw => {
                // Function threw along every path: no instance reaches the caller.
                // Mark escaped conservatively if anything else tries to continue.
                CtorSummary { done: BTreeSet::new(), read_early, escaped: true }
            }
            ScanOutcome::Escaped => {
                intersect_exit(&mut exit_done, &done);
                let mut final_done = exit_done.unwrap_or_default();
                final_done.retain(|x| !read_early.contains(x));
                CtorSummary { done: final_done, read_early, escaped: true }
            }
        }
    }

    fn scan_site(&mut self, seq: &'a [Inst], inst: u32, class: u32) -> BTreeSet<u32> {
        let mut done: BTreeSet<u32> = BTreeSet::new();
        let mut read_early: BTreeSet<u32> = BTreeSet::new();
        let mut exit_done: Option<BTreeSet<u32>> = None;
        let mut undef_locals: BTreeSet<u32> = BTreeSet::new();
        let _ = self.scan_into(
            seq,
            inst,
            class,
            false,
            &mut done,
            &mut read_early,
            &mut exit_done,
            &mut undef_locals,
        );
        done.retain(|x| !read_early.contains(x));
        done
    }

    #[allow(clippy::too_many_arguments)]
    fn scan_into(
        &mut self,
        seq: &'a [Inst],
        inst: u32,
        class: u32,
        in_callee: bool,
        done: &mut BTreeSet<u32>,
        read_early: &mut BTreeSet<u32>,
        exit_done: &mut Option<BTreeSet<u32>>,
        undef_locals: &mut BTreeSet<u32>,
    ) -> ScanOutcome {
        for i in seq {
            match i {
                Inst::Const { dst, value } => {
                    if dst.0 == inst {
                        return ScanOutcome::Escaped;
                    }
                    if matches!(value, ConstVal::Undef) {
                        undef_locals.insert(dst.0);
                    } else {
                        undef_locals.remove(&dst.0);
                    }
                    continue;
                }
                Inst::StoreField { obj, field, src, .. }
                    if obj.0 == inst && src.0 != inst && (self.has_own_slot)(class, field.0) =>
                {
                    if !read_early.contains(&field.0) {
                        done.insert(field.0);
                    }
                    continue;
                }
                Inst::LoadField { dst, obj, field, .. }
                    if obj.0 == inst && dst.0 != inst && (self.has_own_slot)(class, field.0) =>
                {
                    undef_locals.remove(&dst.0);
                    if !done.contains(&field.0) {
                        read_early.insert(field.0);
                    }
                    continue;
                }
                Inst::Call {
                    dst,
                    callee: CalleeRef::Direct { func },
                    recv: Some(r),
                    args,
                    ..
                } if r.0 == inst
                    && !args.iter().any(|x| x.0 == inst)
                    && dst.map_or(true, |d| d.0 != inst) =>
                {
                    if let Some(d) = dst {
                        undef_locals.remove(&d.0);
                    }
                    let sum = self.of_call(func.0, class);
                    for f in sum.read_early {
                        if !done.contains(&f) {
                            read_early.insert(f);
                        }
                    }
                    for f in sum.done {
                        if !read_early.contains(&f) {
                            done.insert(f);
                        }
                    }
                    if sum.escaped {
                        return ScanOutcome::Escaped;
                    }
                    continue;
                }
                Inst::Return { src } if in_callee => {
                    let is_void_ret = match src {
                        None => true,
                        Some(s) => s.0 != inst && undef_locals.contains(&s.0),
                    };
                    if is_void_ret {
                        intersect_exit(exit_done, done);
                        return ScanOutcome::Returned;
                    }
                    return ScanOutcome::Escaped;
                }
                Inst::Throw { src } => {
                    if src.0 == inst {
                        return ScanOutcome::Escaped;
                    }
                    return ScanOutcome::Threw;
                }
                Inst::If { cond, then_body, else_body } => {
                    if cond.0 == inst {
                        return ScanOutcome::Escaped;
                    }
                    let mut dt = done.clone();
                    let mut rt = read_early.clone();
                    let mut ut = undef_locals.clone();
                    let out_t = self.scan_into(
                        then_body, inst, class, in_callee, &mut dt, &mut rt, exit_done, &mut ut,
                    );
                    let mut de = done.clone();
                    let mut re = read_early.clone();
                    let mut ue = undef_locals.clone();
                    let out_e = self.scan_into(
                        else_body, inst, class, in_callee, &mut de, &mut re, exit_done, &mut ue,
                    );
                    *read_early = rt.union(&re).copied().collect();
                    undef_locals.retain(|k| ut.contains(k) && ue.contains(k));
                    match (out_t, out_e) {
                        (ScanOutcome::Escaped, _) | (_, ScanOutcome::Escaped) => {
                            *done = dt.intersection(&de).copied().collect();
                            return ScanOutcome::Escaped;
                        }
                        (ScanOutcome::FellThrough, ScanOutcome::FellThrough) => {
                            *done = dt.intersection(&de).copied().collect();
                            continue;
                        }
                        (ScanOutcome::FellThrough, ScanOutcome::Returned | ScanOutcome::Threw) => {
                            *done = dt;
                            *undef_locals = ut;
                            continue;
                        }
                        (ScanOutcome::Returned | ScanOutcome::Threw, ScanOutcome::FellThrough) => {
                            *done = de;
                            *undef_locals = ue;
                            continue;
                        }
                        (ScanOutcome::Threw, ScanOutcome::Threw) => {
                            return ScanOutcome::Threw;
                        }
                        (ScanOutcome::Returned | ScanOutcome::Threw, ScanOutcome::Returned | ScanOutcome::Threw) => {
                            return ScanOutcome::Returned;
                        }
                    }
                }
                _ => {}
            }
            let mut flat: Vec<&Inst> = Vec::new();
            flatten_inst(std::slice::from_ref(i), &mut flat);
            let mut ends = false;
            for j in &flat {
                if let Some(d) = inst_def_local(j) {
                    undef_locals.remove(&d);
                }
                match j {
                    Inst::LoadField { dst, obj, field, .. }
                        if obj.0 == inst && dst.0 != inst && (self.has_own_slot)(class, field.0) =>
                    {
                        if !done.contains(&field.0) {
                            read_early.insert(field.0);
                        }
                    }
                    // A store inside a loop/try does not establish definite initialization,
                    // nor does it expose the instance.
                    Inst::StoreField { obj, field, src, .. }
                        if obj.0 == inst && src.0 != inst && (self.has_own_slot)(class, field.0) => {}
                    Inst::Return { .. } if in_callee => ends = true,
                    other => {
                        if inst_def_local(other) == Some(inst)
                            || any_used_local_shallow(other, &mut |u| u == inst)
                        {
                            ends = true;
                        }
                    }
                }
            }
            if ends {
                return ScanOutcome::Escaped;
            }
        }
        ScanOutcome::FellThrough
    }
}

fn intersect_exit(exit_done: &mut Option<BTreeSet<u32>>, cur: &BTreeSet<u32>) {
    match exit_done {
        Some(prev) => prev.retain(|x| cur.contains(x)),
        None => *exit_done = Some(cur.clone()),
    }
}

/// Per class, the own/inherited fields stored before any read or escape of the
/// new instance at every allocation site and class-value constructor.
pub fn first_stored_fields<F>(
    world: &WorldAudit<'_>,
    has_own_slot: F,
) -> BTreeMap<u32, BTreeSet<u32>>
where
    F: Fn(u32, u32) -> bool,
{
    let mut fs = FirstStores {
        world,
        has_own_slot,
        memo: BTreeMap::new(),
        active: BTreeSet::new(),
    };
    let mut out: BTreeMap<u32, BTreeSet<u32>> = BTreeMap::new();
    let meet = |out: &mut BTreeMap<u32, BTreeSet<u32>>, class: u32, got: BTreeSet<u32>| match out
        .get_mut(&class)
    {
        Some(cur) => cur.retain(|x| got.contains(x)),
        None => {
            out.insert(class, got);
        }
    };
    fn sites<'b>(seq: &'b [Inst], found: &mut Vec<(&'b [Inst], u32, u32)>) {
        for (k, i) in seq.iter().enumerate() {
            match i {
                Inst::AllocObject { dst, class_id: Some(c), .. } => {
                    found.push((&seq[k + 1..], dst.0, c.0));
                }
                Inst::Loop { cond_body, body, .. } => {
                    sites(cond_body, found);
                    sites(body, found);
                }
                Inst::If { then_body, else_body, .. } => {
                    sites(then_body, found);
                    sites(else_body, found);
                }
                Inst::TryCatch { try_body, catch_body, finally_body, .. } => {
                    sites(try_body, found);
                    sites(catch_body, found);
                    sites(finally_body, found);
                }
                _ => {}
            }
        }
    }
    for f in &world.program.functions {
        let mut found: Vec<(&[Inst], u32, u32)> = Vec::new();
        sites(&f.body, &mut found);
        for (rest, dst, class) in found {
            let got = fs.scan_site(rest, dst, class);
            meet(&mut out, class, got);
        }
    }
    for (&class, &ctor) in &world.ctor_of {
        let got = fs.of_call(ctor, class).done;
        meet(&mut out, class, got);
    }
    out
}

// ---------------------------------------------------------------------------
// 2. S2 Receiver-Class Soundness (`compute_safe_subclasses`)
// ---------------------------------------------------------------------------

/// Proven runtime class-set lattice for a local, parameter, field, or return:
/// - `Bot`: only `undefined`, `null`, or unreachable.
/// - `Subtree(c)`: `{undefined, null} ∪ instances of below(c)`.
/// - `Top`: arbitrary / unproven value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ProvenClass {
    Bot,
    Subtree(u32),
    Top,
}

impl ProvenClass {
    fn join(self, other: Self, world: &WorldAudit<'_>) -> Self {
        match (self, other) {
            (ProvenClass::Bot, x) | (x, ProvenClass::Bot) => x,
            (ProvenClass::Top, _) | (_, ProvenClass::Top) => ProvenClass::Top,
            (ProvenClass::Subtree(a), ProvenClass::Subtree(b)) => match world.lca(a, b) {
                Some(l) => ProvenClass::Subtree(l),
                None => ProvenClass::Top,
            },
        }
    }

    fn narrow_instanceof(self, cid: u32, world: &WorldAudit<'_>) -> Self {
        match self {
            ProvenClass::Bot => ProvenClass::Bot,
            ProvenClass::Top => ProvenClass::Subtree(cid),
            ProvenClass::Subtree(cur) => {
                if world.is_subclass_of(cur, cid) {
                    ProvenClass::Subtree(cur)
                } else if world.is_subclass_of(cid, cur) {
                    ProvenClass::Subtree(cid)
                } else {
                    ProvenClass::Bot
                }
            }
        }
    }

    fn satisfies_subtree(self, target: u32, world: &WorldAudit<'_>) -> bool {
        match self {
            ProvenClass::Bot => true,
            ProvenClass::Subtree(c) => world.is_subclass_of(c, target),
            ProvenClass::Top => false,
        }
    }
}

#[derive(Clone, Default)]
struct RecvState {
    /// Sparse map of locals whose proven class is strictly below `Top`
    /// (`Bot` or `Subtree(c)`). Absent entries represent `ProvenClass::Top`.
    vals: BTreeMap<u32, ProvenClass>,
    /// `cond_local -> (obj_local, class_id, true_means_instanceof)`
    pending_instof: BTreeMap<u32, (u32, u32, bool)>,
}

impl RecvState {
    fn get(&self, l: u32) -> ProvenClass {
        self.vals.get(&l).copied().unwrap_or(ProvenClass::Top)
    }

    fn set_val_only(&mut self, l: u32, v: ProvenClass) {
        if v == ProvenClass::Top {
            self.vals.remove(&l);
        } else {
            self.vals.insert(l, v);
        }
    }

    fn set(&mut self, l: u32, v: ProvenClass, seen: &mut BTreeMap<u32, ProvenClass>, world: &WorldAudit<'_>) {
        self.set_val_only(l, v);
        if !self.pending_instof.is_empty() {
            self.pending_instof.retain(|&k, p| k != l && p.0 != l);
        }
        let cur = seen.get(&l).copied().unwrap_or(ProvenClass::Bot);
        if cur != ProvenClass::Top {
            let nxt = cur.join(v, world);
            if nxt != cur || !seen.contains_key(&l) {
                seen.insert(l, nxt);
            }
        }
    }

    fn kill_top(&mut self, l: u32, seen: &mut BTreeMap<u32, ProvenClass>, world: &WorldAudit<'_>) {
        self.set(l, ProvenClass::Top, seen, world);
    }

    fn kill_vals_top(&mut self, defs: &BTreeSet<u32>) {
        if !self.vals.is_empty() {
            for &d in defs {
                self.vals.remove(&d);
            }
        }
        if !self.pending_instof.is_empty() {
            self.pending_instof.retain(|k, p| !defs.contains(k) && !defs.contains(&p.0));
        }
    }

    fn join_with(&mut self, other: &RecvState, world: &WorldAudit<'_>) {
        // Absent = Top, and `Top.join(x) == Top`, so only keys present in BOTH maps survive.
        self.vals.retain(|k, v| {
            if let Some(&b) = other.vals.get(k) {
                let j = v.join(b, world);
                if j == ProvenClass::Top {
                    false
                } else {
                    *v = j;
                    true
                }
            } else {
                false
            }
        });
        if !self.pending_instof.is_empty() {
            self.pending_instof.retain(|k, v| other.pending_instof.get(k) == Some(v));
        }
    }
}

/// Whole-program S2 receiver-class soundness certificate.
#[derive(Debug, Clone, Default)]
pub struct ReceiverSoundness {
    /// Subclasses (`parent.is_some()`, `stable`) whose entire hierarchy has every
    /// unguarded subclass `local_class` receiver proven to hold only
    /// `{undefined, null} ∪ below(declared_class)`.
    pub safe_subclasses: BTreeSet<u32>,
    /// Root classes whose instances are proven to never be forged from `Top`
    /// (e.g. `JSON.parse` / plain objects) at any `local_class` receiver.
    pub safe_roots: BTreeSet<u32>,
    /// Soundly proven receiver subtree class per `(fn_id, local_id)`: when present,
    /// `local_id` in `fn_id` is proven to hold only `{undefined, null} ∪ below(cid)`
    /// (empty if the fixpoint did not converge).
    pub proven_local_class: BTreeMap<u32, BTreeMap<u32, u32>>,
}

/// Compute S2 `safe_subclasses` (and `safe_roots`) across the whole program.
///
/// `local_class_by_fn` maps `func_id -> local_class_map(f)` matching `emit_c`.
/// `direct_only_fn` returns `direct_only_class(...)` for a `(func_id, obj, cls, field)`.
pub fn compute_safe_subclasses<D, B>(
    world: &WorldAudit<'_>,
    indirect: &BTreeSet<u32>,
    local_class_by_fn: &BTreeMap<u32, BTreeMap<u32, u32>>,
    direct_only_fn: D,
    is_boxed_field: B,
) -> ReceiverSoundness
where
    D: Fn(u32, u32, u32, u32) -> Option<u32>,
    B: Fn(u32, u32) -> bool,
{
    if !world.closed_receivers || world.program.version < 3 {
        return ReceiverSoundness::default();
    }

    let exports: BTreeSet<u32> = world.program.exports.iter().map(|e| e.0).collect();

    // Per-function metadata: params, this_local, claimed local_class map, plain literals.
    let mut fn_params: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    let mut fn_this: BTreeMap<u32, Option<u32>> = BTreeMap::new();
    let mut fn_claimed: BTreeMap<u32, BTreeMap<u32, u32>> = BTreeMap::new();
    let mut fn_plain_lits: BTreeMap<u32, BTreeSet<u32>> = BTreeMap::new();

    for f in &world.program.functions {
        fn_params.insert(f.id.0, f.params.iter().map(|p| p.0).collect());
        let tl = this_local_of(f, &world.fclass);
        fn_this.insert(f.id.0, tl);
        let mut claimed = local_class_by_fn.get(&f.id.0).cloned().unwrap_or_default();
        if let Some(&mc) = world.fclass.get(&f.id.0) {
            if let Some(p0) = this_param(f) {
                claimed.insert(p0.0, mc);
            }
        }
        if let Some(&cc) = world.ctor_class.get(&f.id.0) {
            if f.takes_this {
                if let Some(p0) = this_param(f) {
                    claimed.entry(p0.0).or_insert(cc);
                }
            }
        }
        fn_claimed.insert(f.id.0, claimed);

        // Locals defined solely as plain non-class object literals (`AllocObject { class_id: None }`).
        let mut lits = BTreeSet::new();
        let mut non_lits = BTreeSet::new();
        let mut flat = Vec::new();
        flatten_inst(&f.body, &mut flat);
        for inst in &flat {
            match inst {
                Inst::AllocObject { dst, class_id: None, .. } => {
                    if !non_lits.contains(&dst.0) {
                        lits.insert(dst.0);
                    }
                }
                _ => {
                    if let Some(d) = inst_def_local(inst) {
                        lits.remove(&d);
                        non_lits.insert(d);
                    }
                }
            }
        }
        fn_plain_lits.insert(f.id.0, lits);
    }

    // Track boxed stable class fields (including internal capture-context structs
    // so module-level `const` instances flow cleanly) `(owner, field) -> ProvenClass`.
    let mut field_owners: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    let mut safe_field: BTreeMap<(u32, u32), ProvenClass> = BTreeMap::new();
    for c in &world.program.classes {
        if world.family.contains_key(&c.id.0) {
            continue;
        }
        let fam = world.family_of(c.id.0);
        for fld in &c.own_fields {
            if world.declaring_class(c.id.0, fld.0) != Some(c.id.0) {
                continue;
            }
            let ok = fam.iter().all(|&m| {
                world.classes.get(&m).is_some_and(|cd| cd.stable)
                    && is_boxed_field(m, fld.0)
            });
            if ok {
                safe_field.insert((c.id.0, fld.0), ProvenClass::Bot);
                field_owners.entry(fld.0).or_default().push(c.id.0);
            }
        }
    }

    // Parameter and return proven classes (optimistic from Bot -> join upward to Top).
    let mut param_class: BTreeMap<(u32, u32), ProvenClass> = BTreeMap::new();
    let mut ret_class: BTreeMap<u32, ProvenClass> = BTreeMap::new();

    for f in &world.program.functions {
        ret_class.insert(f.id.0, ProvenClass::Bot);
        let is_entry = matches!(f.name.as_deref(), Some("__module_init" | "main"));
        let is_export = exports.contains(&f.id.0);
        let pure_ctor_cls = world.pure_ctors.get(&f.id.0).copied();
        let is_ind = indirect.contains(&f.id.0);
        let tp = if f.takes_this { this_param(f).map(|p| p.0) } else { None };

        let cap = f.capture_count as usize;
        for (idx, &p) in f.params.iter().map(|l| &l.0).enumerate() {
            let init = if idx < cap {
                // Captured environment cells are bound only at `AllocClosure` / `AllocClassValue`
                // creation sites (never passed by indirect callers).
                if is_entry || is_export {
                    ProvenClass::Top
                } else {
                    ProvenClass::Bot
                }
            } else if Some(p) == tp {
                if let Some(cc) = pure_ctor_cls {
                    // `ts_construct` guarantees an instance of `cc` (or subclass).
                    ProvenClass::Subtree(cc)
                } else if is_ind || is_entry || is_export || f.is_async || f.is_generator {
                    ProvenClass::Top
                } else {
                    ProvenClass::Bot
                }
            } else if is_entry
                || is_export
                || f.is_async
                || f.is_generator
                || (is_ind
                    && (pure_ctor_cls.is_none() || world.dynamic_new_ctors.contains(&f.id.0)))
            {
                ProvenClass::Top
            } else {
                ProvenClass::Bot
            };
            param_class.insert((f.id.0, p), init);
        }
    }

    // Monotone fixpoint (each entry can move Bot -> Subtree -> ancestor -> Top; converges fast).
    let mut all_seen_by_fn: BTreeMap<u32, BTreeMap<u32, ProvenClass>> = BTreeMap::new();
    let owner_of = |dc: u32, fid: u32| -> Option<(u32, u32)> {
        let d = world.declaring_class(dc, fid)?;
        Some((world.family.get(&d).copied().unwrap_or(d), fid))
    };

    let mut converged = false;
    for _round in 0..24 {
        let mut changed = false;
        all_seen_by_fn.clear();

        for f in &world.program.functions {
            let mut st = RecvState::default();
            let mut seen: BTreeMap<u32, ProvenClass> = BTreeMap::new();
            for p in &f.params {
                let pc = param_class.get(&(f.id.0, p.0)).copied().unwrap_or(ProvenClass::Top);
                st.set(p.0, pc, &mut seen, world);
            }
            let synth_this: Option<(u32, u32)> = world
                .ctor_class
                .get(&f.id.0)
                .copied()
                .filter(|_| f.takes_this && !world.fclass.contains_key(&f.id.0))
                .zip(this_param(f).map(|p| p.0));
            let plain_lits = &fn_plain_lits[&f.id.0];

            #[allow(clippy::too_many_arguments)]
            fn walk<D>(
                block: &[Inst],
                fn_id: u32,
                synth_this: Option<(u32, u32)>,
                plain_lits: &BTreeSet<u32>,
                world: &WorldAudit<'_>,
                fn_params: &BTreeMap<u32, Vec<u32>>,
                field_owners: &BTreeMap<u32, Vec<u32>>,
                direct_only_fn: &D,
                owner_of: &dyn Fn(u32, u32) -> Option<(u32, u32)>,
                st: &mut RecvState,
                seen: &mut BTreeMap<u32, ProvenClass>,
                param_class: &mut BTreeMap<(u32, u32), ProvenClass>,
                ret_class: &mut BTreeMap<u32, ProvenClass>,
                safe_field: &mut BTreeMap<(u32, u32), ProvenClass>,
                changed: &mut bool,
            ) -> bool
            where
                D: Fn(u32, u32, u32, u32) -> Option<u32>,
            {
                let join_param = |param_class: &mut BTreeMap<(u32, u32), ProvenClass>,
                                  key: (u32, u32),
                                  val: ProvenClass,
                                  changed: &mut bool| {
                    let cur = param_class.get(&key).copied().unwrap_or(ProvenClass::Top);
                    let nxt = cur.join(val, world);
                    if nxt != cur {
                        param_class.insert(key, nxt);
                        *changed = true;
                    }
                };
                let join_field = |safe_field: &mut BTreeMap<(u32, u32), ProvenClass>,
                                  key: (u32, u32),
                                  val: ProvenClass,
                                  changed: &mut bool| {
                    if let Some(&cur) = safe_field.get(&key) {
                        let nxt = cur.join(val, world);
                        if nxt != cur {
                            safe_field.insert(key, nxt);
                            *changed = true;
                        }
                    }
                };

                for inst in block {
                    match inst {
                        Inst::Const { dst, value } => {
                            let v = if matches!(value, ConstVal::Undef | ConstVal::Null) {
                                ProvenClass::Bot
                            } else {
                                ProvenClass::Top
                            };
                            st.set(dst.0, v, seen, world);
                        }
                        Inst::AllocObject { dst, class_id: Some(c), .. } => {
                            st.set(dst.0, ProvenClass::Subtree(c.0), seen, world);
                        }
                        Inst::AllocObject { dst, class_id: None, .. } => {
                            st.kill_top(dst.0, seen, world);
                        }
                        Inst::AllocClosure { dst, func, captures, .. } => {
                            if let Some(fps) = fn_params.get(&func.0) {
                                for (i, cap) in captures.iter().enumerate() {
                                    if let Some(&p) = fps.get(i) {
                                        let cv = st.get(cap.cell.0);
                                        join_param(param_class, (func.0, p), cv, changed);
                                    }
                                }
                            }
                            st.kill_top(dst.0, seen, world);
                        }
                        Inst::AllocClassValue { dst, ctor, captures, .. } => {
                            if let Some(fps) = fn_params.get(&ctor.0) {
                                for (i, cap) in captures.iter().enumerate() {
                                    if let Some(&p) = fps.get(i) {
                                        let cv = st.get(cap.cell.0);
                                        join_param(param_class, (ctor.0, p), cv, changed);
                                    }
                                }
                            }
                            st.kill_top(dst.0, seen, world);
                        }
                        Inst::Copy { dst, src } => {
                            let v = st.get(src.0);
                            let pend = st.pending_instof.get(&src.0).copied();
                            st.set(dst.0, v, seen, world);
                            if let Some(p) = pend {
                                if p.0 != dst.0 {
                                    st.pending_instof.insert(dst.0, p);
                                }
                            }
                        }
                        Inst::ConstructResult { dst, inst: obj_inst, ret } => {
                            let v = st.get(obj_inst.0).join(st.get(ret.0), world);
                            st.set(dst.0, v, seen, world);
                        }
                        Inst::UnOp { dst, op, operand } if op == "!" => {
                            let pend = st.pending_instof.get(&operand.0).copied();
                            st.kill_top(dst.0, seen, world);
                            if let Some((x, cid, flag)) = pend {
                                if x != dst.0 {
                                    st.pending_instof.insert(dst.0, (x, cid, !flag));
                                }
                            }
                        }
                        Inst::LoadField { dst, obj, field, cls, .. } => {
                            let v = direct_only_fn(fn_id, obj.0, *cls, field.0)
                                .and_then(|dc| owner_of(dc, field.0))
                                .and_then(|k| safe_field.get(&k).copied())
                                .unwrap_or(ProvenClass::Top);
                            st.set(dst.0, v, seen, world);
                        }
                        Inst::StoreField { obj, field, src, cls, .. } => {
                            let val = st.get(src.0);
                            if let Some(owners) = field_owners.get(&field.0) {
                                match direct_only_fn(fn_id, obj.0, *cls, field.0) {
                                    Some(dc) => {
                                        if let Some(k) = owner_of(dc, field.0) {
                                            join_field(safe_field, k, val, changed);
                                        }
                                    }
                                    None if plain_lits.contains(&obj.0) => {}
                                    None if synth_this.is_some_and(|(_, th)| th == obj.0) => {
                                        match synth_this.and_then(|(sc, _)| owner_of(sc, field.0)) {
                                            Some(k) => join_field(safe_field, k, val, changed),
                                            None => {
                                                for &oc in owners {
                                                    join_field(safe_field, (oc, field.0), val, changed);
                                                }
                                            }
                                        }
                                    }
                                    None => {
                                        for &oc in owners {
                                            join_field(safe_field, (oc, field.0), val, changed);
                                        }
                                    }
                                }
                            }
                        }
                        Inst::CallBuiltinStatic { dst: Some(d), builtin, args }
                            if builtin.starts_with("instanceof.class:") && !args.is_empty() =>
                        {
                            let cid = builtin["instanceof.class:".len()..].parse::<u32>().ok();
                            st.kill_top(d.0, seen, world);
                            if let Some(c) = cid {
                                if args[0].0 != d.0 {
                                    st.pending_instof.insert(d.0, (args[0].0, c, true));
                                }
                            }
                        }
                        Inst::CallSpread { dst, callee, .. } => {
                            for t in world.targets_of(callee) {
                                if let Some(fps) = fn_params.get(&t) {
                                    for &p in fps {
                                        join_param(param_class, (t, p), ProvenClass::Top, changed);
                                    }
                                }
                            }
                            if let Some(d) = dst {
                                st.kill_top(d.0, seen, world);
                            }
                        }
                        Inst::Call { dst, callee, recv, args, .. } => {
                            let targets = world.targets_of(callee);
                            let is_method_call = matches!(callee, CalleeRef::Method { .. });
                            let is_poly_method = matches!(
                                callee,
                                CalleeRef::Method { recv_stable: true, .. }
                            ) && targets.len() > 1;
                            let mut argv: Vec<ProvenClass> = Vec::with_capacity(args.len() + 1);
                            if let Some(r) = recv {
                                argv.push(st.get(r.0));
                            }
                            for a in args {
                                argv.push(st.get(a.0));
                            }
                            for &t in &targets {
                                let Some(fps) = fn_params.get(&t) else { continue };
                                let cap = world
                                    .funcs
                                    .get(&t)
                                    .map_or(0usize, |tf| tf.capture_count as usize);
                                let t_cls = world.fclass.get(&t).copied();
                                // For `Direct`/`Set` calls, `argv` carries leading capture cells first
                                // (matching `emit_c`'s direct entry convention), unless `cap > 0 && recv.is_some()`
                                // (a method with captures invoked directly). For `Method` calls, captures
                                // live in the prototype's closure environment so `argv` starts at `this`.
                                if is_method_call || (cap > 0 && recv.is_some()) {
                                    for (arg_idx, &p) in fps.iter().skip(cap).enumerate() {
                                        let val = if arg_idx == 0 && recv.is_some() && is_poly_method {
                                            match t_cls {
                                                Some(mc) => ProvenClass::Subtree(mc),
                                                None => argv[0],
                                            }
                                        } else {
                                            argv.get(arg_idx).copied().unwrap_or(ProvenClass::Bot)
                                        };
                                        join_param(param_class, (t, p), val, changed);
                                    }
                                } else {
                                    for (arg_idx, &p) in fps.iter().enumerate() {
                                        let val = argv.get(arg_idx).copied().unwrap_or(ProvenClass::Bot);
                                        join_param(param_class, (t, p), val, changed);
                                    }
                                }
                            }
                            if let Some(d) = dst {
                                let ret_v = if targets.is_empty() {
                                    ProvenClass::Top
                                } else {
                                    let mut acc = ProvenClass::Bot;
                                    for &t in &targets {
                                        let rt = ret_class.get(&t).copied().unwrap_or(ProvenClass::Top);
                                        acc = acc.join(rt, world);
                                    }
                                    acc
                                };
                                st.set(d.0, ret_v, seen, world);
                            }
                        }
                        Inst::Return { src } => {
                            let val = src.map_or(ProvenClass::Bot, |s| st.get(s.0));
                            let cur = ret_class.get(&fn_id).copied().unwrap_or(ProvenClass::Top);
                            let nxt = cur.join(val, world);
                            if nxt != cur {
                                ret_class.insert(fn_id, nxt);
                                *changed = true;
                            }
                            return false;
                        }
                        Inst::Throw { .. } | Inst::Break { .. } | Inst::Continue { .. } => {
                            return false;
                        }
                        Inst::If { cond, then_body, else_body } => {
                            let pend = st.pending_instof.get(&cond.0).copied();
                            let mut else_st = st.clone();
                            if let Some((x, cid, true_is_instof)) = pend {
                                if true_is_instof {
                                    let narrowed = st.get(x).narrow_instanceof(cid, world);
                                    st.set_val_only(x, narrowed);
                                } else {
                                    let narrowed = else_st.get(x).narrow_instanceof(cid, world);
                                    else_st.set_val_only(x, narrowed);
                                }
                            }
                            let then_live = walk(
                                then_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, st, seen, param_class,
                                ret_class, safe_field, changed,
                            );
                            let else_live = walk(
                                else_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, &mut else_st, seen,
                                param_class, ret_class, safe_field, changed,
                            );
                            match (then_live, else_live) {
                                (true, true) => st.join_with(&else_st, world),
                                (false, true) => *st = else_st,
                                (false, false) => return false,
                                (true, false) => {}
                            }
                        }
                        Inst::Loop { cond, cond_body, body, .. } => {
                            let mut defs = BTreeSet::new();
                            collect_block_defs(cond_body, &mut defs);
                            collect_block_defs(body, &mut defs);
                            // Widen loop-carried variables conservatively to Top in `st.vals`
                            // (without falsely tainting `seen` for fresh allocations inside the loop).
                            st.kill_vals_top(&defs);
                            let mut iter_st = st.clone();
                            if walk(
                                cond_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, &mut iter_st, seen,
                                param_class, ret_class, safe_field, changed,
                            ) {
                                if let Some((x, cid, true)) = iter_st.pending_instof.get(&cond.0).copied() {
                                    let narrowed = iter_st.get(x).narrow_instanceof(cid, world);
                                    iter_st.set_val_only(x, narrowed);
                                }
                                walk(
                                    body, fn_id, synth_this, plain_lits, world, fn_params,
                                    field_owners, direct_only_fn, owner_of, &mut iter_st, seen,
                                    param_class, ret_class, safe_field, changed,
                                );
                            }
                        }
                        Inst::TryCatch { try_body, catch_var, catch_body, finally_body } => {
                            let mut try_defs = BTreeSet::new();
                            collect_block_defs(try_body, &mut try_defs);
                            let mut catch_defs = BTreeSet::new();
                            collect_block_defs(catch_body, &mut catch_defs);
                            let mut fin_defs = BTreeSet::new();
                            collect_block_defs(finally_body, &mut fin_defs);

                            let mut t_st = st.clone();
                            walk(
                                try_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, &mut t_st, seen,
                                param_class, ret_class, safe_field, changed,
                            );

                            let mut c_st = st.clone();
                            c_st.kill_vals_top(&try_defs);
                            if let Some(v) = catch_var {
                                c_st.kill_top(v.0, seen, world);
                            }
                            walk(
                                catch_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, &mut c_st, seen,
                                param_class, ret_class, safe_field, changed,
                            );

                            st.kill_vals_top(&try_defs);
                            st.kill_vals_top(&catch_defs);
                            if let Some(v) = catch_var {
                                st.kill_top(v.0, seen, world);
                            }
                            let fin_live = walk(
                                finally_body, fn_id, synth_this, plain_lits, world, fn_params,
                                field_owners, direct_only_fn, owner_of, st, seen, param_class,
                                ret_class, safe_field, changed,
                            );
                            if !fin_live {
                                return false;
                            }
                            st.kill_vals_top(&fin_defs);
                        }
                        _ => {
                            if let Some(d) = inst_def_local(inst) {
                                st.kill_top(d, seen, world);
                            }
                        }
                    }
                }
                true
            }

            walk(
                &f.body, f.id.0, synth_this, plain_lits, world, &fn_params, &field_owners,
                &direct_only_fn, &owner_of, &mut st, &mut seen, &mut param_class, &mut ret_class,
                &mut safe_field, &mut changed,
            );
            all_seen_by_fn.insert(f.id.0, seen);
        }

        if !changed {
            converged = true;
            break;
        }
    }

    // Disqualify any hierarchy where ANY subclass `local_class` receiver (anywhere in the
    // program) failed its subtree proof, protecting against both same-layout field aliasing
    // and sibling store-past-the-end corruption.
    let mut unsafe_sub_roots: BTreeSet<u32> = BTreeSet::new();
    let mut unsafe_all_roots: BTreeSet<u32> = BTreeSet::new();
    let log_detail = std::env::var("TSAOT_SOUNDNESS_LOG").as_deref() == Ok("2");
    let mut fail_samples: BTreeMap<u32, String> = BTreeMap::new();

    for f in &world.program.functions {
        let Some(claimed) = fn_claimed.get(&f.id.0) else { continue };
        let seen = all_seen_by_fn.get(&f.id.0);
        for (&loc, &cid) in claimed {
            let Some(cd) = world.classes.get(&cid) else { continue };
            let proven = seen.and_then(|m| m.get(&loc).copied()).unwrap_or(ProvenClass::Top);
            if !proven.satisfies_subtree(cid, world) {
                let root = world.root_of.get(&cid).copied().unwrap_or(cid);
                unsafe_all_roots.insert(root);
                if cd.parent.is_some() {
                    unsafe_sub_roots.insert(root);
                    if log_detail {
                        fail_samples.entry(root).or_insert_with(|| {
                            let rname = world.classes.get(&root).and_then(|c| c.name.as_deref()).unwrap_or("?");
                            let cname = cd.name.as_deref().unwrap_or("?");
                            let fname = f.debug_name.as_deref().or(f.name.as_deref()).unwrap_or("?");
                            let is_param = f.params.iter().any(|p| p.0 == loc);
                            let is_ind = indirect.contains(&f.id.0);
                            format!(
                                "root={}({}) sub={}({}) fn={}({}) loc={} param={} ind={} proven={:?}",
                                root, rname, cid, cname, f.id.0, fname, loc, is_param, is_ind, proven
                            )
                        });
                    }
                }
            }
        }
    }
    if log_detail {
        eprintln!("[soundness] has_dynamic_new={} has_json_parse={}", world.has_dynamic_new, world.has_json_parse);
        for (_r, msg) in &fail_samples {
            eprintln!("[soundness]   unsafe hierarchy: {}", msg);
        }
    }

    let mut safe_subclasses: BTreeSet<u32> = BTreeSet::new();
    let mut safe_roots: BTreeSet<u32> = BTreeSet::new();
    // The classes that reach each parameter grow from nothing, round by round: the hierarchies found unsafe
    // by a round that is not the last are what that round had seen, not all that reaches them. A loop that
    // stopped before the fixed point says nothing is safe (a hierarchy whose sibling arrives 25 calls down
    // would have been declared safe, and its subclasses' fields read without a test).
    if !converged {
        if log_detail {
            eprintln!("[soundness] receiver classes did not converge in 24 rounds: no class is safe");
        }
        return ReceiverSoundness::default();
    }
    for c in &world.program.classes {
        if !c.stable || c.is_internal_ctx {
            continue;
        }
        let root = world.root_of.get(&c.id.0).copied().unwrap_or(c.id.0);
        if c.parent.is_none() {
            if !unsafe_all_roots.contains(&root) {
                safe_roots.insert(c.id.0);
            }
        } else if !unsafe_sub_roots.contains(&root)
            && world.classes.get(&root).is_some_and(|rc| rc.stable)
        {
            safe_subclasses.insert(c.id.0);
        }
    }

    let proven_local_class = if converged {
        let mut out: BTreeMap<u32, BTreeMap<u32, u32>> = BTreeMap::new();
        for (fid, seen) in &all_seen_by_fn {
            let mut m = BTreeMap::new();
            for (&loc, &pc) in seen {
                if let ProvenClass::Subtree(cid) = pc {
                    m.insert(loc, cid);
                }
            }
            if !m.is_empty() {
                out.insert(*fid, m);
            }
        }
        out
    } else {
        BTreeMap::new()
    };

    let _ = fn_this;
    ReceiverSoundness { safe_subclasses, safe_roots, proven_local_class }
}

// ---------------------------------------------------------------------------
// 3. `HintGuard::Range` `mu_fields` soundness filter
// ---------------------------------------------------------------------------

/// Built-in / `Object.prototype` / host property names that may return non-`mu`
/// values (numbers, strings, booleans, functions) on fallback `ts_get` lookups.
pub fn is_range_mu_safe_field_name(name: &str) -> bool {
    !name.is_empty()
        && !matches!(
            name,
            "toString"
                | "valueOf"
                | "constructor"
                | "hasOwnProperty"
                | "isPrototypeOf"
                | "propertyIsEnumerable"
                | "toLocaleString"
                | "__proto__"
                | "prototype"
                | "length"
                | "name"
                | "message"
                | "stack"
                | "cause"
                | "size"
                | "byteLength"
                | "byteOffset"
                | "buffer"
                | "BYTES_PER_ELEMENT"
                | "source"
                | "flags"
                | "lastIndex"
                | "index"
                | "input"
                | "groups"
                | "value"
                | "done"
                | "status"
                | "ok"
                | "headers"
                | "url"
                | "body"
                | "type"
                | "code"
                | "errno"
                | "syscall"
                | "path"
                | "pid"
                | "stdout"
                | "stderr"
                | "signal"
                | "killed"
                | "exitCode"
                | "env"
                | "argv"
                | "platform"
                | "arch"
                | "version"
                | "versions"
                | "execPath"
                | "cwd"
                | "next"
                | "return"
                | "throw"
                | "then"
                | "catch"
                | "finally"
        )
}

/// Candidate field ids eligible for `HintGuard::Range` `mu` propagation:
/// excludes getters, class methods, dynamically defined accessors, fields
/// written on Top/untracked objects, builtin/prototype property names, and
/// fields declared with any non-boxed (primitive) slot on any class.
pub fn range_mu_candidate_fields<B>(
    world: &WorldAudit<'_>,
    dyn_acc_fields: &BTreeSet<u32>,
    field_written_on_top: &BTreeSet<u32>,
    has_proto_mutation: bool,
    is_boxed_field: B,
) -> BTreeSet<u32>
where
    B: Fn(u32, u32) -> bool,
{
    if !world.closed_receivers || has_proto_mutation {
        return BTreeSet::new();
    }
    // Any field declared non-boxed on ANY class cannot safely be `mu` on fallback.
    let mut non_boxed: BTreeSet<u32> = BTreeSet::new();
    let mut has_decl: BTreeSet<u32> = BTreeSet::new();
    for c in &world.program.classes {
        for fld in &c.own_fields {
            has_decl.insert(fld.0);
            if !is_boxed_field(c.id.0, fld.0) {
                non_boxed.insert(fld.0);
            }
        }
    }
    let mut out = BTreeSet::new();
    for &fid in &has_decl {
        if non_boxed.contains(&fid)
            || world.getter_fields.contains_key(&fid)
            || world.method_fields.contains(&fid)
            || dyn_acc_fields.contains(&fid)
            || field_written_on_top.contains(&fid)
        {
            continue;
        }
        if is_range_mu_safe_field_name(world.field_name(fid)) {
            out.insert(fid);
        }
    }
    out
}
