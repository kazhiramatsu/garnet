//! Whole-program freeze soundness audit.
//!
//! Covers all three runtime mechanisms that can set `TS_OBJ_FROZEN_BIT`:
//! 1. `Object.freeze` (shallow),
//! 2. `__garnet.publish` / `garnet.shared.publish` (deep object-graph walk),
//! 3. `__garnet.arenaBegin` / `arenaEnd` (stamping cells allocated inside a
//!    shared-worker arena).
//!
//! Designed to stay fast (`< 50ms`) and 100% general without ad-hoc per-program
//! precision heuristics.

use crate::escape_ir::{CalleeRef, ConstVal, Function, Inst, Program};
use crate::soundness::world::{collect_block_defs, flatten_inst, WorldAudit};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

/// Audit of whether `Object.freeze` can reach a class instance.
#[derive(Debug, Clone, Copy, Default)]
pub struct ObjectFreezeAudit {
    /// True if `Object.freeze` (directly on a non-literal or indirectly) may hit a class instance.
    pub may_hit_class: bool,
    /// True if `Object.freeze` may be invoked indirectly (via `LoadBuiltinFn`, dynamic `"freeze"` lookup, etc.).
    pub indirect: bool,
}

/// Read-only certificate of classes whose instances can never have `TS_OBJ_FROZEN_BIT` set.
#[derive(Debug, Clone, Default)]
pub struct FreezeFacts {
    /// Class ids whose instances are never frozen anywhere in the program.
    pub never_frozen_classes: BTreeSet<u32>,
    /// Class ids `c` such that every class in `below(c)` is in `never_frozen_classes`
    /// (safe for `HintGuard::Range`/`Leaf` and `CandField` store checks).
    pub never_frozen_subtrees: BTreeSet<u32>,
    /// Class ids `c` such that every class in `below(root(c))` and its generic family
    /// is in `never_frozen_classes` (safe for unguarded `local_class` stores).
    pub never_frozen_hierarchies: BTreeSet<u32>,
}

/// Locals defined exclusively by fresh non-class literals (`AllocObject { class_id: None }`,
/// `AllocArray`) within a single function.
fn literal_defs(block: &[Inst], lits: &mut BTreeSet<u32>) {
    let mut flat = Vec::new();
    flatten_inst(block, &mut flat);
    let mut non_lits: BTreeSet<u32> = BTreeSet::new();
    for inst in &flat {
        match inst {
            Inst::AllocObject { dst, class_id: None, .. } | Inst::AllocArray { dst, .. } => {
                if !non_lits.contains(&dst.0) {
                    lits.insert(dst.0);
                }
            }
            _ => {
                if let Some(d) = crate::soundness::world::inst_def_local(inst) {
                    lits.remove(&d);
                    non_lits.insert(d);
                }
            }
        }
    }
}

/// Single-pass whole-program audit of `Object.freeze` reachability to class instances.
pub fn audit_object_freeze(program: &Program) -> ObjectFreezeAudit {
    let field_name = |fid: u32| -> &str {
        program
            .fields
            .get(fid as usize)
            .and_then(|f| f.name.as_deref())
            .unwrap_or("")
    };
    let mut direct_nonlit = false;
    let mut indirect = false;
    for f in &program.functions {
        let mut lits = BTreeSet::new();
        literal_defs(&f.body, &mut lits);
        let mut flat = Vec::new();
        flatten_inst(&f.body, &mut flat);
        for inst in flat {
            match inst {
                Inst::CallBuiltinStatic { builtin, args, .. }
                | Inst::CallBuiltin { builtin, args, .. }
                    if builtin == "object.freeze" =>
                {
                    if !args.first().is_some_and(|a| lits.contains(&a.0)) {
                        direct_nonlit = true;
                    }
                }
                Inst::LoadBuiltinFn { builtin, .. } if builtin == "object.freeze" => {
                    indirect = true;
                }
                Inst::Call {
                    callee: CalleeRef::Method { recv_stable: false, method_field: Some(mf), .. },
                    ..
                } if field_name(mf.0) == "freeze" => {
                    indirect = true;
                }
                Inst::LoadField { field, .. } if field_name(field.0) == "freeze" => {
                    indirect = true;
                }
                Inst::Const { value: ConstVal::Str { value }, .. } if value == "freeze" => {
                    indirect = true;
                }
                _ => {}
            }
        }
    }
    ObjectFreezeAudit { may_hit_class: direct_nonlit || indirect, indirect }
}

/// Recognizes the balanced arena wrapper idiom:
/// ```js
/// __garnet.arenaBegin();
/// try { ... } finally { __garnet.arenaEnd(); }
/// ```
/// Returning `Some(try_body)` certifies that calling `f` cannot freeze any
/// object allocated *before* the call (provided `try_body` itself does not freeze
/// existing objects). Objects allocated *inside* `try_body` ARE stamped frozen
/// by `arenaEnd()` in a shared worker.
pub fn balanced_arena_try_body<'a, M>(
    f: &'a Function,
    garnet_arena_patched: bool,
    method_name: M,
) -> Option<&'a [Inst]>
where
    M: Fn(u32, Option<crate::escape_ir::FieldId>) -> &'a str,
{
    if garnet_arena_patched || f.is_async || f.is_generator || f.body.len() < 3 {
        return None;
    }
    let mut garnet_locs: BTreeSet<u32> = BTreeSet::new();
    let mut idx = 0usize;
    while idx < f.body.len() {
        match &f.body[idx] {
            Inst::LoadBuiltinFn { dst, builtin }
                if matches!(builtin.as_str(), "globalref.__garnet" | "globalobj.__garnet") =>
            {
                garnet_locs.insert(dst.0);
                idx += 1;
            }
            Inst::Copy { dst, src } if garnet_locs.contains(&src.0) => {
                garnet_locs.insert(dst.0);
                idx += 1;
            }
            _ => break,
        }
    }
    if garnet_locs.is_empty() || idx + 2 != f.body.len() {
        return None;
    }
    let begin_recv = match &f.body[idx] {
        Inst::Call {
            callee: CalleeRef::Method { method, recv_stable: false, method_field, .. },
            recv: Some(r),
            args,
            ..
        } if garnet_locs.contains(&r.0)
            && args.is_empty()
            && method_name(method.0, *method_field) == "arenaBegin" =>
        {
            r.0
        }
        _ => return None,
    };
    let Inst::TryCatch { try_body, catch_body, finally_body, .. } = &f.body[idx + 1] else {
        return None;
    };
    if !catch_body.is_empty() || finally_body.len() != 1 {
        return None;
    }
    match &finally_body[0] {
        Inst::Call {
            callee: CalleeRef::Method { method, recv_stable: false, method_field, .. },
            recv: Some(r),
            args,
            ..
        } if r.0 == begin_recv
            && args.is_empty()
            && method_name(method.0, *method_field) == "arenaEnd" => {}
        _ => return None,
    }
    let mut try_defs = BTreeSet::new();
    collect_block_defs(try_body, &mut try_defs);
    if try_defs.contains(&begin_recv) {
        return None;
    }
    Some(try_body.as_slice())
}

/// Fast, bounded, whole-program class freeze certificate.
///
/// Proves classes never-frozen in `< 1ms` when a program has no `Object.freeze`
/// on class instances and no `publish` / `arena` calls, and handles programs with
/// bounded arena scopes (without dynamic `publish`) via a fast call-graph BFS.
#[allow(clippy::too_many_arguments)]
pub fn compute_freeze_facts(
    world: &WorldAudit<'_>,
    indirect: &BTreeSet<u32>,
    object_freeze: ObjectFreezeAudit,
    frozen_tests_on: bool,
    has_proto_mutation: bool,
    garnet_arena_patched: bool,
    garnet_publish_patched: bool,
    balanced_arena_bodies: &BTreeMap<u32, &[Inst]>,
) -> FreezeFacts {
    if !world.closed_receivers
        || !frozen_tests_on
        || object_freeze.indirect
        || has_proto_mutation
        || garnet_arena_patched
        || garnet_publish_patched
    {
        return FreezeFacts::default();
    }

    // Scan for direct `publish`, unbalanced `arena`, and direct `Object.freeze` sites.
    let mut has_publish = false;
    let mut has_unbalanced_arena = false;
    let mut has_direct_obj_freeze_nonlit = false;
    let mut fn_callees: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    let mut fn_has_unknown_call: BTreeSet<u32> = BTreeSet::new();
    let mut fn_alloc_classes: BTreeMap<u32, Vec<u32>> = BTreeMap::new();

    for f in &world.program.functions {
        let mut lits = BTreeSet::new();
        literal_defs(&f.body, &mut lits);
        let is_balanced = balanced_arena_bodies.contains_key(&f.id.0);
        let scan_body: &[Inst] = balanced_arena_bodies.get(&f.id.0).copied().unwrap_or(&f.body);
        let mut flat = Vec::new();
        flatten_inst(scan_body, &mut flat);

        let mut callees: Vec<u32> = Vec::new();
        let mut allocs: Vec<u32> = Vec::new();

        for inst in flat {
            match inst {
                Inst::AllocObject { class_id: Some(c), .. } => {
                    allocs.push(c.0);
                }
                Inst::NewDynamic { .. } => {
                    fn_has_unknown_call.insert(f.id.0);
                }
                Inst::CallBuiltinStatic { builtin, args, .. }
                | Inst::CallBuiltin { builtin, args, .. } => {
                    if builtin == "object.freeze" {
                        if !args.first().is_some_and(|a| lits.contains(&a.0)) {
                            has_direct_obj_freeze_nonlit = true;
                        }
                    } else if builtin.starts_with("garnet.shared.publish") {
                        has_publish = true;
                    } else if builtin.starts_with("garnet.arena.") {
                        has_unbalanced_arena = true;
                    }
                }
                Inst::LoadBuiltinFn { builtin, .. } => {
                    if builtin.starts_with("garnet.shared.publish") {
                        has_publish = true;
                    } else if builtin.starts_with("garnet.arena.") {
                        has_unbalanced_arena = true;
                    }
                }
                Inst::Call { callee, .. } | Inst::CallSpread { callee, .. } => match callee {
                    CalleeRef::Direct { func } => callees.push(func.0),
                    CalleeRef::Set { funcs } => callees.extend(funcs.iter().map(|g| g.0)),
                    CalleeRef::Method { recv_class, method, recv_stable, method_field } => {
                        let mname = method_field
                            .map(|mf| world.field_name(mf.0))
                            .unwrap_or("");
                        if mname == "publish" {
                            has_publish = true;
                        } else if mname == "arenaBegin" || mname == "arenaEnd" {
                            if !is_balanced {
                                has_unbalanced_arena = true;
                            }
                        }
                        if let Some(ts) =
                            world.callee_method_targets(recv_class.0, method.0, *recv_stable)
                        {
                            callees.extend(ts.iter().copied());
                        } else {
                            fn_has_unknown_call.insert(f.id.0);
                        }
                    }
                    CalleeRef::Value { .. } | CalleeRef::Unknown => {
                        fn_has_unknown_call.insert(f.id.0);
                    }
                },
                _ => {}
            }
        }
        fn_callees.insert(f.id.0, callees);
        fn_alloc_classes.insert(f.id.0, allocs);
    }

    // Conservatively bail out when deep graph `publish`, unbalanced `arena`, or
    // non-literal `Object.freeze` is present (avoids heavy interprocedural graph
    // reachability while staying 100% sound and < 50ms).
    if has_publish || has_unbalanced_arena || has_direct_obj_freeze_nonlit {
        return FreezeFacts::default();
    }

    // Compute classes potentially allocated inside any balanced arena scope.
    let mut may_freeze_classes: BTreeSet<u32> = BTreeSet::new();
    if !balanced_arena_bodies.is_empty() {
        let mut visited: BTreeSet<u32> = BTreeSet::new();
        let mut queue: VecDeque<u32> = VecDeque::new();
        let mut expanded_indirect = false;

        for &fid in balanced_arena_bodies.keys() {
            if visited.insert(fid) {
                queue.push_back(fid);
            }
        }
        while let Some(fid) = queue.pop_front() {
            if let Some(allocs) = fn_alloc_classes.get(&fid) {
                may_freeze_classes.extend(allocs.iter().copied());
            }
            if fn_has_unknown_call.contains(&fid) && !expanded_indirect {
                expanded_indirect = true;
                if world.has_dynamic_new {
                    // Any class value may be dynamically constructed inside the arena.
                    return FreezeFacts::default();
                }
                for &ind in indirect {
                    if visited.insert(ind) {
                        queue.push_back(ind);
                    }
                }
            }
            if let Some(cs) = fn_callees.get(&fid) {
                for &c in cs {
                    if visited.insert(c) {
                        queue.push_back(c);
                    }
                }
            }
        }
    }

    let mut never_frozen_classes: BTreeSet<u32> = BTreeSet::new();
    for c in &world.program.classes {
        if !may_freeze_classes.contains(&c.id.0) {
            never_frozen_classes.insert(c.id.0);
        }
    }

    build_freeze_facts(world, never_frozen_classes)
}

/// Lift per-class `never_frozen_classes` to `never_frozen_subtrees` and
/// `never_frozen_hierarchies`.
pub fn build_freeze_facts(
    world: &WorldAudit<'_>,
    never_frozen_classes: BTreeSet<u32>,
) -> FreezeFacts {
    let mut never_frozen_subtrees: BTreeSet<u32> = BTreeSet::new();
    let mut never_frozen_hierarchies: BTreeSet<u32> = BTreeSet::new();
    if never_frozen_classes.is_empty() {
        return FreezeFacts::default();
    }
    for c in &world.program.classes {
        let cid = c.id.0;
        if world.below(cid).iter().all(|d| never_frozen_classes.contains(d)) {
            never_frozen_subtrees.insert(cid);
        }
        let root = world.root_of.get(&cid).copied().unwrap_or(cid);
        let fam_ok = world.family_of(root).iter().all(|&fr| {
            world.below(fr).iter().all(|d| never_frozen_classes.contains(d))
        });
        if fam_ok {
            never_frozen_hierarchies.insert(cid);
        }
    }
    FreezeFacts { never_frozen_classes, never_frozen_subtrees, never_frozen_hierarchies }
}
