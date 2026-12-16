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

use crate::escape_ir::{ArgSpec, CalleeRef, ConstVal, Function, Inst, Program};
use crate::soundness::receiver::ReceiverSoundness;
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

/// Resolved indirect call targets of a local callable from 0-CFA callable flow.
#[derive(Debug, Clone, Default)]
pub struct CallableTargets {
    /// Concrete `FunctionId`s that may flow into this local.
    pub funcs: Vec<u32>,
    /// True if a freezing builtin (`Object.freeze` / `__garnet.publish` / `__garnet.arenaBegin`) may flow here.
    pub may_freeze_builtin: bool,
    /// True if an unmodeled/wild callable may flow here (`CF_WILD_SRC`).
    pub is_wild: bool,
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

// ---------------------------------------------------------------------------
// Whole-program publish & shallow-freeze reachability graph (O(V + E))
// ---------------------------------------------------------------------------

const NODE_TOP: u32 = 0;
const NODE_EXC: u32 = 1;
const NODE_WILD_RECV: u32 = 2;
const NODE_WILD_ARG: u32 = 3;
const NODE_WILD_RET: u32 = 4;
const NODE_IPC: u32 = 5;
const NODE_ASYNC: u32 = 6;
const FIXED_NODES: u32 = 7;
const MAX_TRACKED_FIELDS: usize = 16;
const MAX_ARENA_SPECS: usize = 16;

#[derive(Clone, Copy)]
struct FieldStore {
    field: u32,
    src: u32,
}

#[derive(Clone, Copy)]
struct FieldLoad {
    obj: u32,
    field: u32,
}

/// Linear-time whole-program reachability graph proving which classes can NEVER
/// be visited by `ts_publish(...)` (deep heap walk) or `Object.freeze(...)` (shallow).
///
/// Tracks four monotone node properties plus per-field extraction sets:
/// - `shallow_read[u]`: value read from `u` may reach `Object.freeze` (shallow).
/// - `pub_read[u]`: value read from `u` may be visited by `ts_publish` (deep).
/// - `pub_cont[u]`: `u` may hold a reference to a published container, so anything
///   stored into `u` becomes `pub_read`.
/// - `ext_all_read[u]` / `ext_all_cont[u]`: any element or property extracted from `u`
///   may reach `ts_publish`, without freezing `u` itself.
/// - `ext_field_read[u]` / `ext_field_cont[u]`: field `f` read from `u` may reach
///   `ts_publish` directly (bridges to `pub_read[src]`).
/// - `nested_ext_field_read[u]` / `nested_ext_field_cont[u]`: a nested sub-property of
///   `u.f` may reach `ts_publish` (bridges to `ext_all_read[src]` without freezing `src`).
struct PublishGraph {
    num_nodes: usize,
    class_base: u32,
    num_classes: usize,
    proto_base: u32,
    global_base: u32,
    ret_base: u32,
    local_base: Vec<u32>,
    local_count: Vec<u32>,
    site_base: u32,
    class_id_to_idx: BTreeMap<u32, u32>,
    class_idx_to_id: Vec<u32>,
    global_id_to_idx: BTreeMap<u32, u32>,
    fn_id_to_idx: BTreeMap<u32, usize>,

    /// Forward value flow: `src -> [dst]`
    fwd: Vec<Vec<u32>>,
    /// Backward value flow: `dst -> [src]`
    bwd: Vec<Vec<u32>>,
    /// Container stores: `container_node -> [stored_value_node]` (any elem/prop/capture)
    stores_any: Vec<Vec<u32>>,
    /// Named field stores: `container_node -> [(field, src)]`
    stores_field: Vec<Vec<FieldStore>>,
    /// Container loads: `dst_node -> [container_node]` (reads element/dynamic prop)
    loads_any: Vec<Vec<u32>>,
    /// Named field loads: `dst_node -> [(obj, field)]`
    loads_field: Vec<Vec<FieldLoad>>,
    /// Bulk container copies (`arr.push(...src)`, `{...src}`, `slice`, `Object.assign`):
    /// `dst_container -> [src_container]`
    copies_any: Vec<Vec<u32>>,
}

impl PublishGraph {
    fn new(world: &WorldAudit<'_>, wild_funcs: &[u32]) -> Self {
        let mut next = FIXED_NODES; // 0=TOP, 1=EXC, 2=WILD_RECV, 3=WILD_ARG, 4=WILD_RET

        let class_base = next;
        let mut class_id_to_idx = BTreeMap::new();
        let mut class_idx_to_id = Vec::with_capacity(world.program.classes.len());
        for (i, c) in world.program.classes.iter().enumerate() {
            class_id_to_idx.insert(c.id.0, i as u32);
            class_idx_to_id.push(c.id.0);
        }
        let num_classes = world.program.classes.len();
        next += num_classes as u32;

        let proto_base = next;
        next += num_classes as u32;

        let global_base = next;
        let mut global_id_to_idx = BTreeMap::new();
        for (i, g) in world.program.globals.iter().enumerate() {
            global_id_to_idx.insert(g.id.0, i as u32);
        }
        next += world.program.globals.len() as u32;

        let ret_base = next;
        let mut fn_id_to_idx = BTreeMap::new();
        for (i, f) in world.program.functions.iter().enumerate() {
            fn_id_to_idx.insert(f.id.0, i);
        }
        next += world.program.functions.len() as u32;

        let mut local_base = Vec::with_capacity(world.program.functions.len());
        let mut local_count = Vec::with_capacity(world.program.functions.len());
        for f in &world.program.functions {
            let mut max_loc = 0u32;
            for p in &f.params {
                max_loc = max_loc.max(p.0 + 1);
            }
            for l in &f.locals {
                max_loc = max_loc.max(l.id.0 + 1);
            }
            let mut flat = Vec::new();
            flatten_inst(&f.body, &mut flat);
            for inst in flat {
                visit_inst_locals(inst, |lid| {
                    max_loc = max_loc.max(lid + 1);
                });
            }
            local_base.push(next);
            local_count.push(max_loc);
            next += max_loc;
        }

        let site_base = next;
        let num_nodes = next as usize;
        let mut g = Self {
            num_nodes,
            class_base,
            num_classes,
            proto_base,
            global_base,
            ret_base,
            local_base,
            local_count,
            site_base,
            class_id_to_idx,
            class_idx_to_id,
            global_id_to_idx,
            fn_id_to_idx,
            fwd: vec![Vec::new(); num_nodes],
            bwd: vec![Vec::new(); num_nodes],
            stores_any: vec![Vec::new(); num_nodes],
            stores_field: vec![Vec::new(); num_nodes],
            loads_any: vec![Vec::new(); num_nodes],
            loads_field: vec![Vec::new(); num_nodes],
            copies_any: vec![Vec::new(); num_nodes],
        };
        // Every class instance can reach its class prototype during `publish`.
        for i in 0..num_classes {
            let cn = g.class_base + i as u32;
            let pn = g.proto_base + i as u32;
            g.store_any(cn, pn);
        }
        // Soundly model native non-freezing builtin functions that may flow into `CF_WILD_SRC`
        // (e.g. `Array.prototype.slice`, `Object.values`, `Number`): they may return their
        // receiver/arguments or elements loaded from them, without conjuring arbitrary classes
        // out of `NODE_TOP`. All JS `wild_funcs` are wired directly below.
        g.val_edge(NODE_WILD_ARG, NODE_WILD_RET);
        g.load_any(NODE_WILD_RET, NODE_WILD_ARG);
        g.val_edge(NODE_WILD_RECV, NODE_WILD_RET);
        g.load_any(NODE_WILD_RET, NODE_WILD_RECV);
        // Any value passed to a native Promise's `resolve(v)` callback flows via `NODE_WILD_ARG`.
        g.val_edge(NODE_WILD_ARG, NODE_ASYNC);
        // Connect wild callable targets ONCE through shared hub nodes (O(|wild|) instead of O(|sites| * |wild|)).
        for &wf in wild_funcs {
            if let Some(&tidx) = g.fn_id_to_idx.get(&wf) {
                let tf = &world.program.functions[tidx];
                let cap = tf.capture_count as usize;
                let arg_base = if tf.takes_this {
                    if let Some(tp) = tf.params.get(cap) {
                        let pn = g.loc(tidx, tp.0);
                        g.val_edge(NODE_WILD_RECV, pn);
                    }
                    cap + 1
                } else {
                    cap
                };
                let rest_idx = tf.rest_param.map(|r| r as usize);
                for pidx in arg_base..tf.params.len() {
                    let pn = g.loc(tidx, tf.params[pidx].0);
                    if rest_idx == Some(pidx) {
                        g.store_any(pn, NODE_WILD_ARG);
                    } else {
                        g.val_edge(NODE_WILD_ARG, pn);
                    }
                }
                let rn = g.ret_node(tidx);
                g.val_edge(rn, NODE_WILD_RET);
            }
        }
        g
    }

    #[inline]
    fn wire_wild_call(&mut self, recv: Option<u32>, args: &[u32], dst: Option<u32>) {
        if let Some(r) = recv {
            self.val_edge(r, NODE_WILD_RECV);
        }
        for &a in args {
            self.val_edge(a, NODE_WILD_ARG);
        }
        if let Some(d) = dst {
            self.val_edge(NODE_WILD_RET, d);
        }
    }

    #[inline]
    fn alloc_site(&mut self) -> u32 {
        let id = self.num_nodes as u32;
        self.num_nodes += 1;
        self.fwd.push(Vec::new());
        self.bwd.push(Vec::new());
        self.stores_any.push(Vec::new());
        self.stores_field.push(Vec::new());
        self.loads_any.push(Vec::new());
        self.loads_field.push(Vec::new());
        self.copies_any.push(Vec::new());
        id
    }

    #[inline]
    fn class_node(&self, cid: u32) -> Option<u32> {
        self.class_id_to_idx.get(&cid).map(|&i| self.class_base + i)
    }

    #[inline]
    fn proto_node(&self, cid: u32) -> Option<u32> {
        self.class_id_to_idx.get(&cid).map(|&i| self.proto_base + i)
    }

    #[inline]
    fn global_node(&self, gid: u32) -> u32 {
        self.global_id_to_idx
            .get(&gid)
            .map(|&i| self.global_base + i)
            .unwrap_or(NODE_TOP)
    }

    #[inline]
    fn ret_node(&self, fn_idx: usize) -> u32 {
        self.ret_base + fn_idx as u32
    }

    #[inline]
    fn loc(&self, fn_idx: usize, lid: u32) -> u32 {
        debug_assert!(lid < self.local_count[fn_idx]);
        self.local_base[fn_idx] + lid
    }

    #[inline]
    fn is_heap_origin(&self, node: u32) -> bool {
        node == NODE_TOP
            || (node >= self.class_base && node < self.global_base) // Class or ClassProto
            || node >= self.site_base
    }

    #[inline]
    fn val_edge(&mut self, src: u32, dst: u32) {
        if src == dst {
            return;
        }
        self.fwd[src as usize].push(dst);
        self.bwd[dst as usize].push(src);
    }

    #[inline]
    fn store_any(&mut self, container: u32, val: u32) {
        self.stores_any[container as usize].push(val);
    }

    #[inline]
    fn store_field(&mut self, container: u32, field: u32, src: u32) {
        self.stores_field[container as usize].push(FieldStore { field, src });
    }

    #[inline]
    fn load_any(&mut self, dst: u32, container: u32) {
        self.loads_any[dst as usize].push(container);
    }

    #[inline]
    fn load_field(&mut self, dst: u32, obj: u32, field: u32) {
        self.loads_field[dst as usize].push(FieldLoad { obj, field });
    }

    #[inline]
    fn copy_any(&mut self, dst_container: u32, src_container: u32) {
        if dst_container == src_container {
            return;
        }
        self.copies_any[dst_container as usize].push(src_container);
    }

    fn wire_call_target(
        &mut self,
        world: &WorldAudit<'_>,
        target_fid: u32,
        recv: Option<u32>,
        args: &[u32],
        dst: Option<u32>,
    ) {
        let Some(&tidx) = self.fn_id_to_idx.get(&target_fid) else { return };
        let tf = &world.program.functions[tidx];
        let cap = tf.capture_count as usize;
        let arg_base = if tf.takes_this {
            if let Some(r) = recv {
                if let Some(tp) = tf.params.get(cap) {
                    let pn = self.loc(tidx, tp.0);
                    self.val_edge(r, pn);
                }
            }
            cap + 1
        } else {
            cap
        };
        let rest_idx = tf.rest_param.map(|r| r as usize);
        for (i, &a) in args.iter().enumerate() {
            let pidx = arg_base + i;
            if let Some(ri) = rest_idx {
                if pidx >= ri {
                    if let Some(rp) = tf.params.get(ri) {
                        let rpn = self.loc(tidx, rp.0);
                        self.store_any(rpn, a);
                    }
                    continue;
                }
            }
            if let Some(p) = tf.params.get(pidx) {
                let pn = self.loc(tidx, p.0);
                self.val_edge(a, pn);
            }
        }
        if let Some(d) = dst {
            let rn = self.ret_node(tidx);
            self.val_edge(rn, d);
        }
    }

    fn wire_call_spread_target(
        &mut self,
        world: &WorldAudit<'_>,
        target_fid: u32,
        recv: Option<u32>,
        fn_idx: usize,
        specs: &[ArgSpec],
        dst: Option<u32>,
    ) {
        let Some(&tidx) = self.fn_id_to_idx.get(&target_fid) else { return };
        let tf = &world.program.functions[tidx];
        let cap = tf.capture_count as usize;
        let arg_base = if tf.takes_this {
            if let Some(r) = recv {
                if let Some(tp) = tf.params.get(cap) {
                    let pn = self.loc(tidx, tp.0);
                    self.val_edge(r, pn);
                }
            }
            cap + 1
        } else {
            cap
        };
        let rest_idx = tf.rest_param.map(|r| r as usize);
        let mut saw_spread = false;
        let mut pos = 0usize;
        for spec in specs {
            match spec {
                ArgSpec::Single { local: l } => {
                    let a = self.loc(fn_idx, l.0);
                    if !saw_spread {
                        let pidx = arg_base + pos;
                        if let Some(ri) = rest_idx {
                            if pidx >= ri {
                                if let Some(rp) = tf.params.get(ri) {
                                    let rpn = self.loc(tidx, rp.0);
                                    self.store_any(rpn, a);
                                }
                                pos += 1;
                                continue;
                            }
                        }
                        if let Some(p) = tf.params.get(pidx) {
                            let pn = self.loc(tidx, p.0);
                            self.val_edge(a, pn);
                        }
                        pos += 1;
                    } else {
                        for pidx in arg_base..tf.params.len() {
                            let pn = self.loc(tidx, tf.params[pidx].0);
                            if rest_idx == Some(pidx) {
                                self.store_any(pn, a);
                            } else {
                                self.val_edge(a, pn);
                            }
                        }
                    }
                }
                ArgSpec::Spread { local: arr } => {
                    let an = self.loc(fn_idx, arr.0);
                    saw_spread = true;
                    for pidx in (arg_base + pos)..tf.params.len() {
                        let pn = self.loc(tidx, tf.params[pidx].0);
                        if rest_idx == Some(pidx) {
                            self.copy_any(pn, an);
                        } else {
                            self.load_any(pn, an);
                        }
                    }
                }
            }
        }
        if let Some(d) = dst {
            let rn = self.ret_node(tidx);
            self.val_edge(rn, d);
        }
    }

    fn wire_unknown_call(&mut self, recv: Option<u32>, args: &[u32], dst: Option<u32>) {
        if let Some(r) = recv {
            self.val_edge(r, NODE_TOP);
        }
        for &a in args {
            self.val_edge(a, NODE_TOP);
        }
        if let Some(d) = dst {
            self.val_edge(NODE_TOP, d);
        }
    }

    fn wire_callback_with_top<F>(
        &mut self,
        world: &WorldAudit<'_>,
        fn_id: u32,
        cb_lid: u32,
        resolve_callee: &F,
    ) where
        F: Fn(u32, u32) -> CallableTargets,
    {
        let targets = resolve_callee(fn_id, cb_lid);
        for &tf in &targets.funcs {
            self.wire_callback_fn_with_top(world, tf);
        }
        if targets.is_wild {
            self.val_edge(NODE_TOP, NODE_WILD_RECV);
            self.val_edge(NODE_TOP, NODE_WILD_ARG);
            self.val_edge(NODE_WILD_RET, NODE_TOP);
        }
    }

    fn wire_callback_fn_with_top(&mut self, world: &WorldAudit<'_>, target_fid: u32) {
        let Some(&tidx) = self.fn_id_to_idx.get(&target_fid) else { return };
        let tf = &world.program.functions[tidx];
        let cap = tf.capture_count as usize;
        for pidx in cap..tf.params.len() {
            let pn = self.loc(tidx, tf.params[pidx].0);
            self.val_edge(NODE_TOP, pn);
        }
        let rn = self.ret_node(tidx);
        self.val_edge(rn, NODE_TOP);
    }

    fn solve(
        &self,
        pub_seeds: &[u32],
        shallow_seeds: &[u32],
        may_freeze_classes: &mut BTreeSet<u32>,
    ) {
        let n = self.num_nodes;
        let mut shallow_read = vec![false; n];
        let mut pub_read = vec![false; n];
        let mut pub_cont = vec![false; n];
        let mut ext_all_read = vec![false; n];
        let mut ext_all_cont = vec![false; n];
        let mut ext_field_read: Vec<Vec<u32>> = vec![Vec::new(); n];
        let mut ext_field_cont: Vec<Vec<u32>> = vec![Vec::new(); n];
        let mut nested_field_read: Vec<Vec<u32>> = vec![Vec::new(); n];
        let mut nested_field_cont: Vec<Vec<u32>> = vec![Vec::new(); n];

        #[derive(Clone, Copy)]
        enum Work {
            ShallowRead(u32),
            PubRead(u32),
            PubCont(u32),
            ExtAllRead(u32),
            ExtAllCont(u32),
            ExtFieldRead(u32, u32),
            ExtFieldCont(u32, u32),
            NestedFieldRead(u32, u32),
            NestedFieldCont(u32, u32),
        }

        let mut q: VecDeque<Work> = VecDeque::new();

        let mark_shallow = |u: u32, arr: &mut [bool], q: &mut VecDeque<Work>| {
            if !arr[u as usize] {
                arr[u as usize] = true;
                q.push_back(Work::ShallowRead(u));
            }
        };
        let mark_pub_read = |u: u32, arr: &mut [bool], q: &mut VecDeque<Work>| {
            if !arr[u as usize] {
                arr[u as usize] = true;
                q.push_back(Work::PubRead(u));
            }
        };
        let mark_pub_cont = |u: u32, arr: &mut [bool], q: &mut VecDeque<Work>| {
            if !arr[u as usize] {
                arr[u as usize] = true;
                q.push_back(Work::PubCont(u));
            }
        };
        let mark_ext_all_read = |u: u32, arr: &mut [bool], q: &mut VecDeque<Work>| {
            if !arr[u as usize] {
                arr[u as usize] = true;
                q.push_back(Work::ExtAllRead(u));
            }
        };
        let mark_ext_all_cont = |u: u32, arr: &mut [bool], q: &mut VecDeque<Work>| {
            if !arr[u as usize] {
                arr[u as usize] = true;
                q.push_back(Work::ExtAllCont(u));
            }
        };
        let mark_ext_field_read = |u: u32,
                                   f: u32,
                                   all: &mut [bool],
                                   vecs: &mut [Vec<u32>],
                                   q: &mut VecDeque<Work>| {
            if all[u as usize] {
                return;
            }
            let v = &mut vecs[u as usize];
            if v.contains(&f) {
                return;
            }
            if v.len() >= MAX_TRACKED_FIELDS {
                v.clear();
                v.shrink_to_fit();
                all[u as usize] = true;
                q.push_back(Work::ExtAllRead(u));
                return;
            }
            v.push(f);
            q.push_back(Work::ExtFieldRead(u, f));
        };
        let mark_ext_field_cont = |u: u32,
                                   f: u32,
                                   pub_c: &[bool],
                                   all: &mut [bool],
                                   vecs: &mut [Vec<u32>],
                                   q: &mut VecDeque<Work>| {
            if pub_c[u as usize] || all[u as usize] {
                return;
            }
            let v = &mut vecs[u as usize];
            if v.contains(&f) {
                return;
            }
            if v.len() >= MAX_TRACKED_FIELDS {
                v.clear();
                v.shrink_to_fit();
                all[u as usize] = true;
                q.push_back(Work::ExtAllCont(u));
                return;
            }
            v.push(f);
            q.push_back(Work::ExtFieldCont(u, f));
        };
        let mark_nested_field_read = |u: u32,
                                      f: u32,
                                      all: &mut [bool],
                                      vecs: &mut [Vec<u32>],
                                      q: &mut VecDeque<Work>| {
            if all[u as usize] {
                return;
            }
            let v = &mut vecs[u as usize];
            if v.contains(&f) {
                return;
            }
            if v.len() >= MAX_TRACKED_FIELDS {
                v.clear();
                v.shrink_to_fit();
                all[u as usize] = true;
                q.push_back(Work::ExtAllRead(u));
                return;
            }
            v.push(f);
            q.push_back(Work::NestedFieldRead(u, f));
        };
        let mark_nested_field_cont = |u: u32,
                                      f: u32,
                                      pub_c: &[bool],
                                      all: &mut [bool],
                                      vecs: &mut [Vec<u32>],
                                      q: &mut VecDeque<Work>| {
            if pub_c[u as usize] || all[u as usize] {
                return;
            }
            let v = &mut vecs[u as usize];
            if v.contains(&f) {
                return;
            }
            if v.len() >= MAX_TRACKED_FIELDS {
                v.clear();
                v.shrink_to_fit();
                all[u as usize] = true;
                q.push_back(Work::ExtAllCont(u));
                return;
            }
            v.push(f);
            q.push_back(Work::NestedFieldCont(u, f));
        };

        for &u in pub_seeds {
            mark_pub_read(u, &mut pub_read, &mut q);
        }
        for &u in shallow_seeds {
            mark_shallow(u, &mut shallow_read, &mut q);
        }

        while let Some(item) = q.pop_front() {
            match item {
                Work::ShallowRead(u) => {
                    if u >= self.class_base && u < self.class_base + self.num_classes as u32 {
                        may_freeze_classes.insert(self.class_idx_to_id[(u - self.class_base) as usize]);
                    }
                    for &src in &self.bwd[u as usize] {
                        mark_shallow(src, &mut shallow_read, &mut q);
                    }
                    for &c in &self.loads_any[u as usize] {
                        mark_ext_all_read(c, &mut ext_all_read, &mut q);
                    }
                    for &fl in &self.loads_field[u as usize] {
                        mark_ext_field_read(fl.obj, fl.field, &mut ext_all_read, &mut ext_field_read, &mut q);
                    }
                }
                Work::PubRead(u) => {
                    if u >= self.class_base && u < self.class_base + self.num_classes as u32 {
                        may_freeze_classes.insert(self.class_idx_to_id[(u - self.class_base) as usize]);
                    }
                    if self.is_heap_origin(u) {
                        mark_pub_cont(u, &mut pub_cont, &mut q);
                    }
                    for &src in &self.bwd[u as usize] {
                        mark_pub_read(src, &mut pub_read, &mut q);
                    }
                    for &c in &self.loads_any[u as usize] {
                        mark_ext_all_read(c, &mut ext_all_read, &mut q);
                    }
                    for &fl in &self.loads_field[u as usize] {
                        mark_ext_field_read(fl.obj, fl.field, &mut ext_all_read, &mut ext_field_read, &mut q);
                    }
                }
                Work::PubCont(u) => {
                    if u == NODE_TOP {
                        mark_ext_all_read(NODE_TOP, &mut ext_all_read, &mut q);
                        mark_ext_all_cont(NODE_TOP, &mut ext_all_cont, &mut q);
                    }
                    for &dst in &self.fwd[u as usize] {
                        mark_pub_cont(dst, &mut pub_cont, &mut q);
                    }
                    for &v in &self.stores_any[u as usize] {
                        mark_pub_read(v, &mut pub_read, &mut q);
                    }
                    for &fs in &self.stores_field[u as usize] {
                        mark_pub_read(fs.src, &mut pub_read, &mut q);
                    }
                    for &sc in &self.copies_any[u as usize] {
                        mark_ext_all_read(sc, &mut ext_all_read, &mut q);
                    }
                }
                Work::ExtAllRead(u) => {
                    if self.is_heap_origin(u) {
                        mark_ext_all_cont(u, &mut ext_all_cont, &mut q);
                    }
                    for &src in &self.bwd[u as usize] {
                        mark_ext_all_read(src, &mut ext_all_read, &mut q);
                    }
                    for &c in &self.loads_any[u as usize] {
                        mark_ext_all_read(c, &mut ext_all_read, &mut q);
                    }
                    for &fl in &self.loads_field[u as usize] {
                        mark_nested_field_read(
                            fl.obj,
                            fl.field,
                            &mut ext_all_read,
                            &mut nested_field_read,
                            &mut q,
                        );
                    }
                }
                Work::ExtAllCont(u) => {
                    for &dst in &self.fwd[u as usize] {
                        mark_ext_all_cont(dst, &mut ext_all_cont, &mut q);
                    }
                    for &v in &self.stores_any[u as usize] {
                        mark_pub_read(v, &mut pub_read, &mut q);
                    }
                    for &fs in &self.stores_field[u as usize] {
                        mark_pub_read(fs.src, &mut pub_read, &mut q);
                    }
                    for &sc in &self.copies_any[u as usize] {
                        mark_ext_all_read(sc, &mut ext_all_read, &mut q);
                    }
                }
                Work::ExtFieldRead(u, f) => {
                    if ext_all_read[u as usize] {
                        continue;
                    }
                    if self.is_heap_origin(u) {
                        mark_ext_field_cont(
                            u,
                            f,
                            &pub_cont,
                            &mut ext_all_cont,
                            &mut ext_field_cont,
                            &mut q,
                        );
                    }
                    for &src in &self.bwd[u as usize] {
                        mark_ext_field_read(src, f, &mut ext_all_read, &mut ext_field_read, &mut q);
                    }
                    for &c in &self.loads_any[u as usize] {
                        mark_ext_all_read(c, &mut ext_all_read, &mut q);
                    }
                    for &fl in &self.loads_field[u as usize] {
                        mark_nested_field_read(
                            fl.obj,
                            fl.field,
                            &mut ext_all_read,
                            &mut nested_field_read,
                            &mut q,
                        );
                    }
                }
                Work::ExtFieldCont(u, f) => {
                    if pub_cont[u as usize] || ext_all_cont[u as usize] {
                        continue;
                    }
                    for &dst in &self.fwd[u as usize] {
                        mark_ext_field_cont(
                            dst,
                            f,
                            &pub_cont,
                            &mut ext_all_cont,
                            &mut ext_field_cont,
                            &mut q,
                        );
                    }
                    // Dynamic/untyped stores into `u` may overwrite field `f`.
                    for &v in &self.stores_any[u as usize] {
                        mark_pub_read(v, &mut pub_read, &mut q);
                    }
                    for &fs in &self.stores_field[u as usize] {
                        if fs.field == f {
                            mark_pub_read(fs.src, &mut pub_read, &mut q);
                        }
                    }
                    for &sc in &self.copies_any[u as usize] {
                        mark_ext_field_read(sc, f, &mut ext_all_read, &mut ext_field_read, &mut q);
                    }
                }
                Work::NestedFieldRead(u, f) => {
                    if ext_all_read[u as usize] {
                        continue;
                    }
                    if self.is_heap_origin(u) {
                        mark_nested_field_cont(
                            u,
                            f,
                            &pub_cont,
                            &mut ext_all_cont,
                            &mut nested_field_cont,
                            &mut q,
                        );
                    }
                    for &src in &self.bwd[u as usize] {
                        mark_nested_field_read(
                            src,
                            f,
                            &mut ext_all_read,
                            &mut nested_field_read,
                            &mut q,
                        );
                    }
                    for &c in &self.loads_any[u as usize] {
                        mark_ext_all_read(c, &mut ext_all_read, &mut q);
                    }
                    for &fl in &self.loads_field[u as usize] {
                        mark_nested_field_read(
                            fl.obj,
                            fl.field,
                            &mut ext_all_read,
                            &mut nested_field_read,
                            &mut q,
                        );
                    }
                }
                Work::NestedFieldCont(u, f) => {
                    if pub_cont[u as usize] || ext_all_cont[u as usize] {
                        continue;
                    }
                    for &dst in &self.fwd[u as usize] {
                        mark_nested_field_cont(
                            dst,
                            f,
                            &pub_cont,
                            &mut ext_all_cont,
                            &mut nested_field_cont,
                            &mut q,
                        );
                    }
                    for &v in &self.stores_any[u as usize] {
                        mark_ext_all_read(v, &mut ext_all_read, &mut q);
                    }
                    for &fs in &self.stores_field[u as usize] {
                        if fs.field == f {
                            mark_ext_all_read(fs.src, &mut ext_all_read, &mut q);
                        }
                    }
                    for &sc in &self.copies_any[u as usize] {
                        mark_nested_field_read(
                            sc,
                            f,
                            &mut ext_all_read,
                            &mut nested_field_read,
                            &mut q,
                        );
                    }
                }
            }
        }
    }
}

fn visit_inst_locals(inst: &Inst, mut f: impl FnMut(u32)) {
    match inst {
        Inst::AllocObject { dst, proto, .. } => {
            f(dst.0);
            if let Some(p) = proto {
                f(p.0);
            }
        }
        Inst::AllocArray { dst, .. } | Inst::NewMap { dst } | Inst::NewSet { dst } => f(dst.0),
        Inst::AllocClosure { dst, captures, .. } | Inst::AllocClassValue { dst, captures, .. } => {
            f(dst.0);
            for c in captures {
                f(c.cell.0);
            }
        }
        Inst::Copy { dst, src }
        | Inst::LoadElem { dst, arr: src }
        | Inst::ArrayLen { dst, arr: src }
        | Inst::StringLen { dst, src }
        | Inst::GenericLen { dst, src }
        | Inst::GetProto { dst, obj: src }
        | Inst::ObjectRest { dst, src, .. }
        | Inst::ObjectCopyProps { dst, src }
        | Inst::LoadMethodValue { dst, recv: src, .. }
        | Inst::HasField { dst, obj: src, .. }
        | Inst::UnOp { dst, operand: src, .. } => {
            f(dst.0);
            f(src.0);
        }
        Inst::LoadField { dst, obj, .. } => {
            f(dst.0);
            f(obj.0);
        }
        Inst::StoreField { obj, src, .. }
        | Inst::StoreElem { arr: obj, src }
        | Inst::ArrayPush { arr: obj, src }
        | Inst::ArrayPushAll { arr: obj, src }
        | Inst::StoreMethod { obj, src, .. } => {
            f(obj.0);
            f(src.0);
        }
        Inst::LoadIndex { dst, arr, index, .. }
        | Inst::LoadFieldDynamic { dst, obj: arr, key: index }
        | Inst::HasFieldDynamic { dst, obj: arr, key: index }
        | Inst::ArraySlice { dst, arr, start: index }
        | Inst::BinOp { dst, lhs: arr, rhs: index, .. }
        | Inst::ConstructResult { dst, inst: arr, ret: index } => {
            f(dst.0);
            f(arr.0);
            f(index.0);
        }
        Inst::StoreIndex { arr, index, src, .. }
        | Inst::StoreFieldDynamic { obj: arr, key: index, src } => {
            f(arr.0);
            f(index.0);
            f(src.0);
        }
        Inst::DeleteField { dst, obj, .. } => {
            if let Some(d) = dst {
                f(d.0);
            }
            f(obj.0);
        }
        Inst::LoadBuiltinFn { dst, .. }
        | Inst::LoadGlobal { dst, .. }
        | Inst::Const { dst, .. }
        | Inst::LoadClassProto { dst, .. } => f(dst.0),
        Inst::StoreGlobal { src, .. }
        | Inst::StoreProtoMethod { src, .. }
        | Inst::Throw { src }
        | Inst::Print { src } => f(src.0),
        Inst::Return { src } => {
            if let Some(s) = src {
                f(s.0);
            }
        }
        Inst::Yield { dst, operand } | Inst::Await { dst, operand } => {
            if let Some(d) = dst {
                f(d.0);
            }
            f(operand.0);
        }
        Inst::SetProto { dst, obj, proto } => {
            if let Some(d) = dst {
                f(d.0);
            }
            f(obj.0);
            f(proto.0);
        }
        Inst::NewDynamic { dst, callee, args, .. } => {
            f(dst.0);
            f(callee.0);
            for a in args {
                f(a.0);
            }
        }
        Inst::Call { dst, callee, recv, args, .. } => {
            if let Some(d) = dst {
                f(d.0);
            }
            if let CalleeRef::Value { local: c } = callee {
                f(c.0);
            }
            if let Some(r) = recv {
                f(r.0);
            }
            for a in args {
                f(a.0);
            }
        }
        Inst::CallSpread { dst, callee, recv, arg_specs } => {
            if let Some(d) = dst {
                f(d.0);
            }
            if let CalleeRef::Value { local: c } = callee {
                f(c.0);
            }
            if let Some(r) = recv {
                f(r.0);
            }
            for sp in arg_specs {
                match sp {
                    ArgSpec::Single { local: a } | ArgSpec::Spread { local: a } => f(a.0),
                }
            }
        }
        Inst::CallBuiltin { dst, recv, args, .. } => {
            if let Some(d) = dst {
                f(d.0);
            }
            f(recv.0);
            for a in args {
                f(a.0);
            }
        }
        Inst::CallBuiltinStatic { dst, args, .. } => {
            if let Some(d) = dst {
                f(d.0);
            }
            for a in args {
                f(a.0);
            }
        }
        Inst::TryCatch { catch_var, .. } => {
            if let Some(cv) = catch_var {
                f(cv.0);
            }
        }
        Inst::Loop { cond, .. } | Inst::If { cond, .. } => f(cond.0),
        Inst::Break { .. } | Inst::Continue { .. } => {}
    }
}

fn is_pure_node_host_method(mname: &str) -> bool {
    matches!(
        mname,
        "readFile"
            | "readFileUtf8"
            | "writeFile"
            | "open"
            | "close"
            | "read"
            | "write"
            | "stat"
            | "statKind"
            | "fileSize"
            | "fstat"
            | "readdir"
            | "readdirEntries"
            | "enableVfsCache"
            | "disableVfsCache"
            | "prefetchDirs"
            | "mkdir"
            | "rmdir"
            | "unlink"
            | "rename"
            | "link"
            | "symlink"
            | "readlink"
            | "realpath"
            | "chmod"
            | "utimes"
            | "truncate"
            | "access"
            | "copyFile"
            | "fsync"
            | "isatty"
            | "ttySize"
            | "lastError"
            | "lastErrno"
            | "argv"
            | "env"
            | "cwd"
            | "chdir"
            | "execPath"
            | "exit"
            | "pid"
            | "ppid"
            | "kill"
            | "umask"
            | "hrtime"
            | "now"
            | "timeOrigin"
            | "rss"
            | "cpuUsage"
            | "hostname"
            | "homedir"
            | "tmpdir"
            | "cpus"
            | "totalmem"
            | "freemem"
            | "loadavg"
            | "uptime"
            | "uname"
            | "userInfo"
            | "utf8Length"
            | "randomBytes"
            | "hash"
            | "writeString"
            | "relink"
            | "inspect"
            | "timerClear"
            | "timerRef"
            | "timerHasRef"
            | "timerRefresh"
            | "immediateClear"
            | "immediateRef"
            | "immediateHasRef"
            | "spawnSync"
            | "spawn"
            | "unwatchFd"
            | "isWorker"
            | "threadId"
            | "killWorker"
            | "workerRef"
            | "closeParentPort"
    )
}

fn is_ipc_node_host_method(mname: &str) -> bool {
    matches!(
        mname,
        "postMessage"
            | "sendToWorker"
            | "spawnWorker"
            | "spawnWorkers"
            | "workerData"
            | "workerHandlers"
            | "onParentMessage"
            | "setWorkerStart"
    )
}

fn is_pure_primitive_builtin(b: &str) -> bool {
    b.starts_with("math.")
        || b.starts_with("number.")
        || b.starts_with("string.")
        || b.starts_with("atomics.")
        || b.starts_with("console.")
        || b.starts_with("date.")
        || b.starts_with("regexp.")
        || b.starts_with("typedarray.")
        || b.starts_with("arraybuffer.")
        || b.starts_with("json.dom.")
        || b.starts_with("instanceof.class:")
        || b.starts_with("symbol.wksym:")
        || b.starts_with("error.new:")
        || b.starts_with("error.init:")
        || b.starts_with("function.nameFromKey")
        || b.starts_with("private.has:")
        || b.starts_with("private.check:")
        || matches!(
            b,
            "array.isArray"
                | "array.indexOf"
                | "array.lastIndexOf"
                | "array.includes"
                | "array.join"
                | "array.toString"
                | "array.pushHole"
                | "map.has"
                | "map.size"
                | "map.delete"
                | "map.clear"
                | "map.cursorNext"
                | "set.has"
                | "set.size"
                | "set.delete"
                | "set.clear"
                | "weakmap.has"
                | "weakmap.delete"
                | "weakset.has"
                | "weakset.delete"
                | "object.hasOwn"
                | "object.is"
                | "object.isExtensible"
                | "object.isFrozen"
                | "object.isSealed"
                | "object.keys"
                | "object.getOwnPropertyNames"
                | "object.getOwnPropertySymbols"
                | "object.forInKeys"
                | "object.forInLive"
                | "object.forInStamp"
                | "object.protoToStringCall"
                | "object.markNamespace"
                | "object.preventExtensions"
                | "object.seal"
                | "object.coercible"
                | "reflect.has"
                | "reflect.isExtensible"
                | "reflect.ownKeys"
                | "reflect.deleteProperty"
                | "reflect.preventExtensions"
                | "global.isFinite"
                | "global.isNaN"
                | "global.parseFloat"
                | "global.parseInt"
                | "global.Boolean"
                | "global.Number"
                | "global.String"
                | "global.BigInt"
                | "global.Symbol"
                | "global.encodeURI"
                | "global.encodeURIComponent"
                | "global.decodeURI"
                | "global.decodeURIComponent"
                | "global.readStdin"
                | "global.fetch"
                | "json.parse"
                | "json.stringify"
                | "json.stringify.indent"
                | "textencoder.new"
                | "textdecoder.new"
                | "textencoder.encode"
                | "textdecoder.decode"
                | "buffer.from"
                | "buffer.alloc"
                | "buffer.allocUnsafe"
                | "buffer.concat"
                | "buffer.isBuffer"
                | "buffer.byteLength"
                | "buffer.toString"
                | "instanceof"
                | "instanceof.dyn"
                | "tdz.hole"
                | "boolean.coerce"
                | "bigint.toNumber"
                | "symbol.new"
                | "symbol.for"
                | "symbol.toString"
                | "key.normalize"
                | "function.prototype"
                | "abortcontroller.new"
                | "forof.isDone"
                | "performance.now"
                | "dynclass.active"
        )
}

/// True for builtins that cannot invoke a callback argument passed to them.
/// (Still excludes `forof.open`/`iter.acquire:*`/`iter.step*`/`forof.next` if
/// custom class iterators exist, and excludes all HOFs like `array.map`,
/// `promise.new`, `function.call`, `function.apply`, `string.replace`, etc.)
fn builtin_has_no_callback_arg(b: &str) -> bool {
    if matches!(b, "string.replace" | "string.replaceAll" | "regexp.quickReplace")
        || b.starts_with("typedarray.from:")
    {
        return false;
    }
    if is_pure_primitive_builtin(b) {
        return true;
    }
    b.starts_with("tdz.check:")
        || b.starts_with("binding.check:")
        || b.starts_with("global.check:")
        || b.starts_with("method.receiver:")
        || b.starts_with("map.cursorSource:")
        || b.starts_with("object.defineData")
        || b.starts_with("object.defineAccessor")
        || b.starts_with("object.methodValue:")
        || b.starts_with("class.proto:")
        || b.starts_with("dynclass.")
        || matches!(
            b,
            "array.at"
                | "array.pop"
                | "array.shift"
                | "array.push"
                | "array.unshift"
                | "array.fill"
                | "array.reverse"
                | "array.copyWithin"
                | "array.splice"
                | "array.spliceDrop"
                | "array.spliceEnd"
                | "array.spliceInsert1"
                | "array.slice"
                | "array.toReversed"
                | "array.flat"
                | "array.values"
                | "array.entries"
                | "array.keys"
                | "array.toSpliced"
                | "array.toSplicedEnd"
                | "array.with"
                | "array.concat"
                | "array.of"
                | "array.construct1"
                | "array.newLength"
                | "global.Array"
                | "map.get"
                | "map.set"
                | "map.seed"
                | "map.values"
                | "map.keys"
                | "map.entries"
                | "map.cursorKey"
                | "map.cursorVal"
                | "map.cursorPair"
                | "map.cursorOrder"
                | "set.add"
                | "set.seed"
                | "set.values"
                | "set.keys"
                | "set.entries"
                | "weakmap.get"
                | "weakmap.set"
                | "weakmap.seed"
                | "weakmap.new"
                | "weakset.add"
                | "weakset.seed"
                | "weakset.new"
                | "global.Map"
                | "global.Set"
                | "global.WeakMap"
                | "global.WeakSet"
                | "object.assign"
                | "object.values"
                | "object.entries"
                | "object.restKeys"
                | "object.fromEntries"
                | "object.create"
                | "object.createProperties"
                | "object.literalProto"
                | "object.defineProperty"
                | "object.definePropertyDyn"
                | "object.defineProperties"
                | "object.definePropertiesDyn"
                | "object.getPrototypeOf"
                | "object.setPrototypeOf"
                | "object.getOwnPropertyDescriptor"
                | "object.getOwnPropertyDescriptors"
                | "reflect.get"
                | "reflect.set"
                | "reflect.defineProperty"
                | "reflect.getPrototypeOf"
                | "reflect.setPrototypeOf"
                | "reflect.getOwnPropertyDescriptor"
                | "global.Object"
                | "symbol.get"
                | "symbol.set"
                | "class.ownStatics"
                | "forof.arraySource"
                | "forof.open"
                | "forof.next"
                | "forof.skip"
                | "iter.acquiredSync"
                | "iter.stepFresh"
                | "iter.stepWith"
                | "iter.checkResult"
                | "iter.invoke"
        )
        || b.starts_with("forof.open:")
        || b.starts_with("forof.method:")
        || b.starts_with("forof.close:")
        || b.starts_with("iter.acquire:")
        || b.starts_with("iter.method:")
        || b.starts_with("iter.close:")
}

/// Filter class getter/setter targets `accs` to those compatible with a receiver
/// soundly proven to hold `{null, undefined} ∪ below(proven_cls)`.
fn matching_accessor_targets(
    world: &WorldAudit<'_>,
    accs: &[u32],
    proven_cls: Option<u32>,
    field_has_dyn_acc: bool,
) -> Vec<u32> {
    if field_has_dyn_acc {
        return accs.to_vec();
    }
    let Some(c) = proven_cls else {
        return accs.to_vec();
    };
    if !world.classes.get(&c).is_some_and(|cd| cd.stable) {
        return accs.to_vec();
    }
    let rc = world.family.get(&c).copied().unwrap_or(c);
    accs.iter()
        .copied()
        .filter(|&af| match world.fclass.get(&af) {
            Some(&owner) => {
                let ro = world.family.get(&owner).copied().unwrap_or(owner);
                world.is_subclass_of(ro, rc) || world.is_subclass_of(rc, ro)
            }
            None => true,
        })
        .collect()
}

fn wire_hof_builtin<F>(
    g: &mut PublishGraph,
    world: &WorldAudit<'_>,
    fn_id: u32,
    fn_idx: usize,
    builtin: &str,
    recv: Option<u32>,
    args: &[crate::escape_ir::LocalId],
    dst: Option<u32>,
    resolve_callee: &F,
    _wild_funcs: &[u32],
) -> bool
where
    F: Fn(u32, u32) -> CallableTargets,
{
    let arg_nodes: Vec<u32> = args.iter().map(|a| g.loc(fn_idx, a.0)).collect();
    // Helper: invoke callback local `cb_lid` with elements extracted from `src_cont`.
    let invoke_cb_elems = |g: &mut PublishGraph,
                           cb_lid: u32,
                           src_cont: u32,
                           this_arg: Option<u32>,
                           pass_elem_to_param: usize,
                           extra_init: Option<u32>,
                           ret_to_cont: Option<u32>,
                           ret_to_val: Option<u32>| {
        let targets = resolve_callee(fn_id, cb_lid);
        let elem_tmp = g.alloc_site();
        g.load_any(elem_tmp, src_cont);
        for tf in targets.funcs {
            let Some(&tidx) = g.fn_id_to_idx.get(&tf) else { continue };
            let fdef = &world.program.functions[tidx];
            let cap = fdef.capture_count as usize;
            let ab = if fdef.takes_this {
                if let Some(ta) = this_arg {
                    if let Some(tp) = fdef.params.get(cap) {
                        let pn = g.loc(tidx, tp.0);
                        g.val_edge(ta, pn);
                    }
                }
                cap + 1
            } else {
                cap
            };
            if let Some(p) = fdef.params.get(ab + pass_elem_to_param) {
                let pn = g.loc(tidx, p.0);
                g.val_edge(elem_tmp, pn);
            }
            if pass_elem_to_param == 1 {
                // reduce(acc, elem): acc receives initial value, elem_tmp (when no init), and previous return
                if let Some(p0) = fdef.params.get(ab) {
                    let p0n = g.loc(tidx, p0.0);
                    if let Some(init) = extra_init {
                        g.val_edge(init, p0n);
                    } else {
                        g.val_edge(elem_tmp, p0n);
                    }
                    let rn = g.ret_node(tidx);
                    g.val_edge(rn, p0n);
                }
            }
            let rn = g.ret_node(tidx);
            if let Some(rc) = ret_to_cont {
                g.store_any(rc, rn);
            }
            if let Some(rv) = ret_to_val {
                g.val_edge(rn, rv);
            }
        }
        if targets.is_wild {
            if let Some(ta) = this_arg {
                g.val_edge(ta, NODE_WILD_RECV);
            }
            g.val_edge(elem_tmp, NODE_WILD_ARG);
            if let Some(init) = extra_init {
                g.val_edge(init, NODE_WILD_ARG);
            }
            if let Some(rc) = ret_to_cont {
                g.store_any(rc, NODE_WILD_RET);
            }
            if let Some(rv) = ret_to_val {
                g.val_edge(NODE_WILD_RET, rv);
            }
        }
    };

    match builtin {
        "array.forEach" | "array.every" | "array.some" | "array.findIndex"
        | "array.findLastIndex" | "map.forEach" | "set.forEach" => {
            if let (Some(r), Some(cb)) = (recv, args.first()) {
                let ta = arg_nodes.get(1).copied();
                invoke_cb_elems(g, cb.0, r, ta, 0, None, None, None);
                if builtin == "map.forEach" {
                    // map.forEach passes (value, key, map) — keys are also in `stores_any(r)`
                    invoke_cb_elems(g, cb.0, r, ta, 1, None, None, None);
                }
            }
            true
        }
        "array.sort" => {
            if let Some(r) = recv {
                if let Some(cb) = args.first() {
                    invoke_cb_elems(g, cb.0, r, None, 0, None, None, None);
                    invoke_cb_elems(g, cb.0, r, None, 1, None, None, None);
                }
                if let Some(d) = dst {
                    g.val_edge(r, d);
                }
            }
            true
        }
        "array.toSorted" => {
            if let Some(r) = recv {
                if let Some(cb) = args.first() {
                    invoke_cb_elems(g, cb.0, r, None, 0, None, None, None);
                    invoke_cb_elems(g, cb.0, r, None, 1, None, None, None);
                }
                if let Some(d) = dst {
                    let s = g.alloc_site();
                    g.val_edge(s, d);
                    g.copy_any(d, r);
                }
            }
            true
        }
        "array.find" | "array.findLast" => {
            if let Some(r) = recv {
                if let Some(cb) = args.first() {
                    let ta = arg_nodes.get(1).copied();
                    invoke_cb_elems(g, cb.0, r, ta, 0, None, None, None);
                }
                if let Some(d) = dst {
                    g.load_any(d, r);
                }
            }
            true
        }
        "array.filter" => {
            if let Some(r) = recv {
                if let Some(cb) = args.first() {
                    let ta = arg_nodes.get(1).copied();
                    invoke_cb_elems(g, cb.0, r, ta, 0, None, None, None);
                }
                if let Some(d) = dst {
                    let s = g.alloc_site();
                    g.val_edge(s, d);
                    g.copy_any(d, r);
                }
            }
            true
        }
        "array.map" => {
            if let Some(r) = recv {
                let d_site = dst.map(|d| {
                    let s = g.alloc_site();
                    g.val_edge(s, d);
                    d
                });
                if let Some(cb) = args.first() {
                    let ta = arg_nodes.get(1).copied();
                    invoke_cb_elems(g, cb.0, r, ta, 0, None, d_site, None);
                }
            }
            true
        }
        "array.flatMap" => {
            if let Some(r) = recv {
                let d_site = dst.map(|d| {
                    let s = g.alloc_site();
                    g.val_edge(s, d);
                    d
                });
                if let Some(cb) = args.first() {
                    let ta = arg_nodes.get(1).copied();
                    let ret_tmp = g.alloc_site();
                    invoke_cb_elems(g, cb.0, r, ta, 0, None, None, Some(ret_tmp));
                    if let Some(d) = d_site {
                        g.store_any(d, ret_tmp);
                        g.copy_any(d, ret_tmp);
                    }
                }
            }
            true
        }
        "array.reduce" | "array.reduceRight" => {
            if let (Some(r), Some(cb)) = (recv, args.first()) {
                let init = arg_nodes.get(1).copied();
                invoke_cb_elems(g, cb.0, r, None, 1, init, None, dst);
                if let (Some(i), Some(d)) = (init, dst) {
                    g.val_edge(i, d);
                }
            }
            true
        }
        _ => false,
    }
}

fn wire_builtin<F>(
    g: &mut PublishGraph,
    world: &WorldAudit<'_>,
    fn_id: u32,
    fn_idx: usize,
    builtin: &str,
    recv: Option<u32>,
    args: &[crate::escape_ir::LocalId],
    dst: Option<u32>,
    lits: &BTreeSet<u32>,
    pub_seeds: &mut Vec<u32>,
    shallow_seeds: &mut Vec<u32>,
    resolve_callee: &F,
    _wild_funcs: &[u32],
) where
    F: Fn(u32, u32) -> CallableTargets,
{
    if builtin.starts_with("garnet.shared.publish") {
        if let Some(a0) = args.first() {
            let n0 = g.loc(fn_idx, a0.0);
            pub_seeds.push(n0);
            if let Some(d) = dst {
                g.val_edge(n0, d);
            }
        }
        return;
    }
    if builtin == "object.freeze" {
        if let Some(a0) = args.first() {
            let n0 = g.loc(fn_idx, a0.0);
            if !lits.contains(&a0.0) {
                shallow_seeds.push(n0);
            }
            if let Some(d) = dst {
                g.val_edge(n0, d);
            }
        }
        return;
    }
    if is_pure_primitive_builtin(builtin) {
        return;
    }
    if wire_hof_builtin(g, world, fn_id, fn_idx, builtin, recv, args, dst, resolve_callee, _wild_funcs)
    {
        return;
    }

    let arg_nodes: Vec<u32> = args.iter().map(|a| g.loc(fn_idx, a.0)).collect();
    match builtin {
        // Container element loads
        "array.at" | "array.pop" | "array.shift" | "map.get" | "map.cursorKey"
        | "map.cursorVal" | "weakmap.get" => {
            if let (Some(r), Some(d)) = (recv, dst) {
                g.load_any(d, r);
            }
        }
        "reflect.get" => {
            if let (Some(&target), Some(d)) = (arg_nodes.first(), dst) {
                g.load_any(d, target);
            }
        }
        // Container writes
        "array.push" | "array.unshift" => {
            if let Some(r) = recv {
                for &a in &arg_nodes {
                    g.store_any(r, a);
                }
            }
        }
        "array.fill" => {
            if let Some(r) = recv {
                if let Some(&v) = arg_nodes.first() {
                    g.store_any(r, v);
                }
                if let Some(d) = dst {
                    g.val_edge(r, d);
                }
            }
        }
        "array.reverse" | "array.copyWithin" => {
            if let (Some(r), Some(d)) = (recv, dst) {
                g.val_edge(r, d);
            }
        }
        "array.splice" | "array.spliceDrop" | "array.spliceEnd" | "array.spliceInsert1" => {
            if let Some(r) = recv {
                for &a in arg_nodes.iter().skip(2) {
                    g.store_any(r, a);
                }
                if builtin == "array.spliceInsert1" {
                    if let Some(&v) = arg_nodes.get(1) {
                        g.store_any(r, v);
                    }
                }
                if let Some(d) = dst {
                    let s = g.alloc_site();
                    g.val_edge(s, d);
                    g.copy_any(d, r);
                }
            }
        }
        "array.slice" | "array.toReversed" | "array.flat" | "array.values" | "array.entries"
        | "array.keys" | "map.values" | "map.keys" | "map.entries" | "map.cursorPair"
        | "map.cursorOrder" | "set.values" | "set.keys" | "set.entries" => {
            if let (Some(r), Some(d)) = (recv, dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                g.copy_any(d, r);
                if builtin == "array.flat" {
                    // Flattening can unwrap nested arrays/containers
                    let inner = g.alloc_site();
                    g.load_any(inner, r);
                    g.copy_any(d, inner);
                }
            }
        }
        "array.toSpliced" | "array.toSplicedEnd" | "array.with" => {
            if let (Some(r), Some(d)) = (recv, dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                g.copy_any(d, r);
                for &a in &arg_nodes {
                    g.store_any(d, a);
                }
            }
        }
        "array.concat" => {
            if let (Some(r), Some(d)) = (recv, dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                g.copy_any(d, r);
                for &a in &arg_nodes {
                    g.store_any(d, a);
                    g.copy_any(d, a);
                }
            }
        }
        "array.of" | "array.construct1" | "array.newLength" | "global.Array" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                if builtin != "array.newLength" {
                    for &a in &arg_nodes {
                        g.store_any(d, a);
                    }
                }
            }
        }
        "array.from" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                if let Some(&src) = arg_nodes.first() {
                    if let Some(cb) = args.get(1) {
                        // Array.from(iterable, mapFn)
                        let ta = arg_nodes.get(2).copied();
                        let targets = resolve_callee(fn_id, cb.0);
                        let elem = g.alloc_site();
                        g.load_any(elem, src);
                        for tf in targets.funcs {
                            g.wire_call_target(world, tf, ta, &[elem], Some(d));
                            if let Some(&tidx) = g.fn_id_to_idx.get(&tf) {
                                let rn = g.ret_node(tidx);
                                g.store_any(d, rn);
                            }
                        }
                        if targets.is_wild {
                            g.wire_wild_call(ta, &[elem], Some(d));
                            g.store_any(d, NODE_WILD_RET);
                        }
                    } else {
                        g.copy_any(d, src);
                    }
                }
            }
        }
        "map.set" | "weakmap.set" => {
            if let Some(r) = recv {
                for &a in &arg_nodes {
                    g.store_any(r, a);
                }
                if let Some(d) = dst {
                    g.val_edge(r, d);
                }
            }
        }
        "set.add" | "weakset.add" => {
            if let Some(r) = recv {
                for &a in &arg_nodes {
                    g.store_any(r, a);
                }
                if let Some(d) = dst {
                    g.val_edge(r, d);
                }
            }
        }
        "map.seed" | "set.seed" | "weakmap.seed" | "weakset.seed" => {
            if let Some(r) = recv {
                for &a in &arg_nodes {
                    // Entries array or iterable of [k, v] pairs
                    let entry = g.alloc_site();
                    g.load_any(entry, a);
                    g.store_any(r, entry);
                    g.copy_any(r, entry);
                }
                if let Some(d) = dst {
                    g.val_edge(r, d);
                }
            }
        }
        "global.Map" | "global.Set" | "global.WeakMap" | "global.WeakSet" | "weakmap.new"
        | "weakset.new" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                for &a in &arg_nodes {
                    let entry = g.alloc_site();
                    g.load_any(entry, a);
                    g.store_any(d, entry);
                    g.copy_any(d, entry);
                }
            }
        }
        "object.assign" => {
            if let Some(&target) = arg_nodes.first() {
                for &src in arg_nodes.iter().skip(1) {
                    g.copy_any(target, src);
                }
                if let Some(d) = dst {
                    g.val_edge(target, d);
                }
            }
        }
        "object.values" | "object.entries" | "object.restKeys" => {
            if let (Some(&src), Some(d)) = (arg_nodes.first(), dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                g.copy_any(d, src);
            }
        }
        "object.fromEntries" => {
            if let (Some(&src), Some(d)) = (arg_nodes.first(), dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                let pair = g.alloc_site();
                g.load_any(pair, src);
                g.copy_any(d, pair);
            }
        }
        "object.create" | "object.createProperties" | "object.literalProto" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                for &a in &arg_nodes {
                    g.store_any(d, a);
                    g.copy_any(d, a);
                }
            }
        }
        "object.defineData" | "object.defineAccessor" | "object.defineProperty"
        | "object.definePropertyDyn" | "object.defineProperties" | "object.definePropertiesDyn"
        | "reflect.defineProperty" | "reflect.set" => {
            let target = recv.or_else(|| arg_nodes.first().copied());
            if let Some(t) = target {
                for &a in &arg_nodes {
                    if a != t {
                        g.store_any(t, a);
                        g.copy_any(t, a);
                    }
                }
                if let Some(d) = dst {
                    g.val_edge(t, d);
                }
            }
        }
        "object.getPrototypeOf" | "reflect.getPrototypeOf" => {
            if let (Some(&target), Some(d)) = (arg_nodes.first(), dst) {
                g.load_any(d, target);
            }
        }
        "object.setPrototypeOf" | "reflect.setPrototypeOf" => {
            if let (Some(&target), Some(&proto)) = (arg_nodes.first(), arg_nodes.get(1)) {
                g.store_any(target, proto);
                if let Some(d) = dst {
                    g.val_edge(target, d);
                }
            }
        }
        "object.getOwnPropertyDescriptor" | "object.getOwnPropertyDescriptors"
        | "reflect.getOwnPropertyDescriptor" => {
            if let (Some(&target), Some(d)) = (arg_nodes.first(), dst) {
                let s = g.alloc_site();
                g.val_edge(s, d);
                g.copy_any(d, target);
            }
        }
        "global.Object" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                if let Some(&a0) = arg_nodes.first() {
                    g.val_edge(a0, d);
                }
            }
        }
        "iter.acquiredSync" | "forof.arraySource" => {
            if let (Some(&it), Some(d)) = (arg_nodes.first().or(recv.as_ref()), dst) {
                g.val_edge(it, d);
                g.copy_any(d, it);
            }
        }
        "iter.stepFresh" | "iter.stepWith" | "iter.checkResult" | "iter.invoke" | "forof.next" => {
            if let Some(d) = dst {
                if let Some(r) = recv {
                    g.load_any(d, r);
                }
                for &a in &arg_nodes {
                    g.load_any(d, a);
                }
            }
        }
        "forof.open" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                if let Some(r) = recv {
                    g.copy_any(d, r);
                }
                if let Some(&a0) = arg_nodes.first() {
                    g.copy_any(d, a0);
                }
            }
        }
        "forof.skip" => {}
        "symbol.get" => {
            if let (Some(&target), Some(d)) = (arg_nodes.first(), dst) {
                g.load_any(d, target);
            }
        }
        "symbol.set" => {
            if let (Some(&target), Some(&val)) = (arg_nodes.first(), arg_nodes.get(2)) {
                g.store_any(target, val);
            }
        }
        "class.ownStatics" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                for &a in &arg_nodes {
                    g.store_any(d, a);
                }
            }
        }
        "function.call" => {
            if let Some(cb) = args.first() {
                let ct = resolve_callee(fn_id, cb.0);
                let call_recv = arg_nodes.get(1).copied();
                let call_args = if arg_nodes.len() > 2 { &arg_nodes[2..] } else { &[] };
                for &tf in &ct.funcs {
                    g.wire_call_target(world, tf, call_recv, call_args, dst);
                }
                if ct.is_wild {
                    g.wire_wild_call(call_recv, call_args, dst);
                }
            }
        }
        "function.apply" => {
            if let Some(cb) = args.first() {
                let ct = resolve_callee(fn_id, cb.0);
                let call_recv = arg_nodes.get(1).copied();
                let elem_arg = arg_nodes.get(2).map(|&arr| {
                    let s = g.alloc_site();
                    g.load_any(s, arr);
                    s
                });
                let call_args: Vec<u32> = elem_arg.into_iter().collect();
                for &tf in &ct.funcs {
                    if let Some(&tidx) = g.fn_id_to_idx.get(&tf) {
                        let fdef = &world.program.functions[tidx];
                        let cap = fdef.capture_count as usize;
                        let ab = if fdef.takes_this {
                            if let Some(r) = call_recv {
                                if let Some(tp) = fdef.params.get(cap) {
                                    let pn = g.loc(tidx, tp.0);
                                    g.val_edge(r, pn);
                                }
                            }
                            cap + 1
                        } else {
                            cap
                        };
                        let rest_idx = fdef.rest_param.map(|r| r as usize);
                        if let Some(ea) = elem_arg {
                            for pidx in ab..fdef.params.len() {
                                let pn = g.loc(tidx, fdef.params[pidx].0);
                                if rest_idx == Some(pidx) {
                                    g.store_any(pn, ea);
                                } else {
                                    g.val_edge(ea, pn);
                                }
                            }
                        }
                        if let Some(d) = dst {
                            let rn = g.ret_node(tidx);
                            g.val_edge(rn, d);
                        }
                    }
                }
                if ct.is_wild {
                    g.wire_wild_call(call_recv, &call_args, dst);
                }
            }
        }
        "promise.new" => {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                // Any value passed to the native `resolve` function flows via NODE_WILD_ARG -> NODE_ASYNC;
                // only affects soundness if this Promise itself reaches `publish(...)`.
                g.store_any(d, NODE_ASYNC);
            }
            if let Some(exec) = args.first() {
                let ct = resolve_callee(fn_id, exec.0);
                // Executor receives fresh native resolve/reject functions (never user classes).
                let res_fn = g.alloc_site();
                let rej_fn = g.alloc_site();
                for &tf in &ct.funcs {
                    g.wire_call_target(world, tf, None, &[res_fn, rej_fn], None);
                }
                if ct.is_wild {
                    g.wire_wild_call(None, &[res_fn, rej_fn], None);
                }
            }
        }
        _ if builtin.starts_with("tdz.check:")
            || builtin.starts_with("binding.check:")
            || builtin.starts_with("global.check:")
            || builtin.starts_with("method.receiver:") =>
        {
            if let (Some(&a0), Some(d)) = (arg_nodes.first().or(recv.as_ref()), dst) {
                g.val_edge(a0, d);
            }
        }
        _ if builtin.starts_with("map.cursorSource:")
            || builtin.starts_with("iter.acquire:")
            || builtin.starts_with("forof.open:") =>
        {
            if let Some(d) = dst {
                let s = g.alloc_site();
                g.val_edge(s, d);
                if let Some(&src) = arg_nodes.first().or(recv.as_ref()) {
                    g.copy_any(d, src);
                }
            }
        }
        _ if builtin.starts_with("forof.method:") || builtin.starts_with("iter.method:") => {
            if let Some(d) = dst {
                if let Some(&src) = recv.as_ref().or(arg_nodes.first()) {
                    g.load_any(d, src);
                }
            }
        }
        _ if builtin.starts_with("forof.close:") || builtin.starts_with("iter.close:") => {}
        _ if builtin.starts_with("object.defineData")
            || builtin.starts_with("object.defineAccessor") =>
        {
            let target = recv.or_else(|| arg_nodes.first().copied());
            if let Some(t) = target {
                for &a in &arg_nodes {
                    if a != t {
                        g.store_any(t, a);
                        g.copy_any(t, a);
                    }
                }
                if let Some(d) = dst {
                    g.val_edge(t, d);
                }
            }
        }
        _ if builtin.starts_with("object.methodValue:") => {
            if let (Some(&target), Some(d)) = (arg_nodes.first().or(recv.as_ref()), dst) {
                g.load_any(d, target);
            }
        }
        _ if builtin.starts_with("class.proto:") => {
            if let Some(d) = dst {
                if let Ok(cid) = builtin["class.proto:".len()..].parse::<u32>() {
                    if let Some(pn) = g.proto_node(cid) {
                        g.val_edge(pn, d);
                    }
                }
            }
        }
        _ => {
            // Sound conservative fallback for any unrecognized builtin.
            g.wire_unknown_call(recv, &arg_nodes, dst);
            for a in args {
                g.wire_callback_with_top(world, fn_id, a.0, resolve_callee);
            }
        }
    }
}

/// Lightweight struct describing pre-scanned facts of a function for Pass 2
/// (multi-parameter-class specialized balanced arena BFS).
struct ArenaFnInfo<'a> {
    scan_body: &'a [Inst],
    /// Locals defined solely as an immutable copy chain from a parameter `p` (`loc -> param_loc`).
    param_alias: BTreeMap<u32, u32>,
    /// Locals defined solely as an `AllocObject { class_id: Some(c) }` (or copy chain from one).
    alloc_class: BTreeMap<u32, u32>,
    /// Parameter locals used as a receiver or forwarded to a call inside this function.
    spec_params: BTreeSet<u32>,
    /// Parameter locals directly used as a `CalleeRef::Method` receiver (highest specialization priority).
    method_recv_params: BTreeSet<u32>,
}

fn build_arena_fn_info<'a>(
    f: &'a Function,
    scan_body: &'a [Inst],
) -> ArenaFnInfo<'a> {
    let mut flat = Vec::new();
    flatten_inst(scan_body, &mut flat);

    // Track locals redefined anywhere in `scan_body`.
    let mut def_count: BTreeMap<u32, u32> = BTreeMap::new();
    for inst in &flat {
        if let Some(d) = crate::soundness::world::inst_def_local(inst) {
            *def_count.entry(d).or_default() += 1;
        }
    }
    let param_set: BTreeSet<u32> = f.params.iter().map(|p| p.0).collect();

    // Seed single-assignment `AllocObject(Some(c))` and unmodified params.
    let mut param_alias: BTreeMap<u32, u32> = BTreeMap::new();
    for &p in &param_set {
        if def_count.get(&p).copied().unwrap_or(0) == 0 {
            param_alias.insert(p, p);
        }
    }
    let mut alloc_class: BTreeMap<u32, u32> = BTreeMap::new();
    for inst in &flat {
        if let Inst::AllocObject { dst, class_id: Some(c), .. } = inst {
            if def_count.get(&dst.0).copied().unwrap_or(0) == 1 && !param_set.contains(&dst.0) {
                alloc_class.insert(dst.0, c.0);
            }
        }
    }
    // Propagate through single-def `Copy` chains (up to 4 hops; handles all TS temporaries).
    for _ in 0..4 {
        let mut changed = false;
        for inst in &flat {
            if let Inst::Copy { dst, src } = inst {
                if def_count.get(&dst.0).copied().unwrap_or(0) == 1 && !param_set.contains(&dst.0) {
                    if let Some(&p) = param_alias.get(&src.0) {
                        if param_alias.insert(dst.0, p).is_none() {
                            changed = true;
                        }
                    }
                    if let Some(&c) = alloc_class.get(&src.0) {
                        if alloc_class.insert(dst.0, c).is_none() {
                            changed = true;
                        }
                    }
                }
            }
        }
        if !changed {
            break;
        }
    }

    // Identify which params are actually used as receivers or passed to calls.
    let mut spec_params: BTreeSet<u32> = BTreeSet::new();
    let mut method_recv_params: BTreeSet<u32> = BTreeSet::new();
    for inst in &flat {
        match inst {
            Inst::LoadField { obj, .. } | Inst::StoreField { obj, .. } => {
                if let Some(&p) = param_alias.get(&obj.0) {
                    spec_params.insert(p);
                }
            }
            Inst::Call { callee, recv, args, .. } => {
                if let Some(r) = recv {
                    if let Some(&p) = param_alias.get(&r.0) {
                        spec_params.insert(p);
                        if matches!(callee, CalleeRef::Method { .. }) {
                            method_recv_params.insert(p);
                        }
                    }
                }
                for a in args {
                    if let Some(&p) = param_alias.get(&a.0) {
                        spec_params.insert(p);
                    }
                }
            }
            Inst::CallSpread { callee, recv, arg_specs, .. } => {
                if let Some(r) = recv {
                    if let Some(&p) = param_alias.get(&r.0) {
                        spec_params.insert(p);
                        if matches!(callee, CalleeRef::Method { .. }) {
                            method_recv_params.insert(p);
                        }
                    }
                }
                for sp in arg_specs {
                    if let ArgSpec::Single { local } = sp {
                        if let Some(&p) = param_alias.get(&local.0) {
                            spec_params.insert(p);
                        }
                    }
                }
            }
            _ => {}
        }
    }

    ArenaFnInfo { scan_body, param_alias, alloc_class, spec_params, method_recv_params }
}

/// Collect locals in `f` that strictly hold the native `__garnet` runtime namespace.
fn garnet_namespace_locs(body: &[Inst]) -> BTreeSet<u32> {
    let mut flat = Vec::new();
    flatten_inst(body, &mut flat);
    let mut garnet: BTreeSet<u32> = BTreeSet::new();
    let mut non_garnet: BTreeSet<u32> = BTreeSet::new();
    for inst in &flat {
        match inst {
            Inst::LoadBuiltinFn { dst, builtin }
                if matches!(builtin.as_str(), "globalref.__garnet" | "globalobj.__garnet") =>
            {
                if !non_garnet.contains(&dst.0) {
                    garnet.insert(dst.0);
                }
            }
            Inst::Copy { dst, src } if garnet.contains(&src.0) && !non_garnet.contains(&dst.0) => {
                garnet.insert(dst.0);
            }
            _ => {
                if let Some(d) = crate::soundness::world::inst_def_local(inst) {
                    garnet.remove(&d);
                    non_garnet.insert(d);
                }
            }
        }
    }
    garnet
}

/// Fast, bounded, 100% general whole-program class freeze certificate.
///
/// Proves classes never-frozen across all three freezing mechanisms (`Object.freeze`,
/// `__garnet.publish`, and balanced `arena` scopes) using:
/// 1. 1-parameter-class specialized call-graph BFS from balanced arena bodies
///    (using `ReceiverSoundness`, 0-CFA `resolve_callee`, and `node_host` provenance), and
/// 2. Linear-time `O(V + E)` whole-program publish/freeze reachability (`PublishGraph`)
///    when `publish(...)` or non-literal `Object.freeze(...)` is present.
#[allow(clippy::too_many_arguments)]
pub fn compute_freeze_facts<F, NH, TC, TA, TAM, FM>(
    world: &WorldAudit<'_>,
    indirect: &BTreeSet<u32>,
    recv_sound: &ReceiverSoundness,
    dyn_acc_fields: &BTreeSet<u32>,
    object_freeze: ObjectFreezeAudit,
    frozen_tests_on: bool,
    has_proto_mutation: bool,
    garnet_arena_patched: bool,
    garnet_publish_patched: bool,
    node_host_patched: bool,
    textcodec_patched: bool,
    balanced_arena_bodies: &BTreeMap<u32, &[Inst]>,
    resolve_callee: F,
    is_node_host: NH,
    is_text_codec: TC,
    is_typedarray: TA,
    ta_method_targets: TAM,
    field_method_targets: FM,
    all_gen_fns: &[u32],
    wild_funcs: &[u32],
    wild_has_freezer: bool,
) -> FreezeFacts
where
    F: Fn(u32, u32) -> CallableTargets,
    NH: Fn(u32, u32) -> bool,
    TC: Fn(u32, u32) -> bool,
    TA: Fn(u32, u32) -> bool,
    TAM: Fn(u32) -> Option<CallableTargets>,
    FM: Fn(u32) -> CallableTargets,
{
    if !world.closed_receivers
        || !frozen_tests_on
        || object_freeze.indirect
        || has_proto_mutation
        || garnet_arena_patched
        || garnet_publish_patched
        || wild_has_freezer
    {
        return FreezeFacts::default();
    }

    // Pass 1: Scan for direct `publish`, unbalanced `arena`, direct `Object.freeze`,
    // and precompute lightweight per-function metadata for Pass 2.
    let mut has_publish = false;
    let mut has_indirect_publish = false;
    let mut has_unbalanced_arena = false;
    let mut has_direct_obj_freeze_nonlit = false;
    let mut arena_info: BTreeMap<u32, ArenaFnInfo<'_>> = BTreeMap::new();

    for f in &world.program.functions {
        let mut lits = BTreeSet::new();
        literal_defs(&f.body, &mut lits);
        let is_balanced = balanced_arena_bodies.contains_key(&f.id.0);
        let scan_body: &[Inst] = balanced_arena_bodies.get(&f.id.0).copied().unwrap_or(&f.body);
        let mut flat = Vec::new();
        flatten_inst(scan_body, &mut flat);

        for inst in &flat {
            match inst {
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
                    } else if !builtin_has_no_callback_arg(builtin) {
                        for a in args {
                            if resolve_callee(f.id.0, a.0).may_freeze_builtin {
                                has_indirect_publish = true;
                            }
                        }
                    }
                }
                Inst::LoadBuiltinFn { builtin, .. } => {
                    if builtin.starts_with("garnet.shared.publish") {
                        has_indirect_publish = true;
                    } else if builtin.starts_with("garnet.arena.") {
                        has_unbalanced_arena = true;
                    }
                }
                Inst::Call { callee, .. } => match callee {
                    CalleeRef::Method { recv_stable, method_field, .. } => {
                        let mname = method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                        if mname == "publish" && !*recv_stable {
                            has_publish = true;
                        } else if (mname == "arenaBegin" || mname == "arenaEnd") && !is_balanced {
                            has_unbalanced_arena = true;
                        }
                    }
                    CalleeRef::Value { local: c } => {
                        if resolve_callee(f.id.0, c.0).may_freeze_builtin {
                            has_indirect_publish = true;
                        }
                    }
                    _ => {}
                },
                Inst::CallSpread { callee, .. } => match callee {
                    CalleeRef::Method { recv_stable, method_field, .. } => {
                        let mname = method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                        if mname == "publish" && !*recv_stable {
                            has_indirect_publish = true;
                        } else if (mname == "arenaBegin" || mname == "arenaEnd") && !is_balanced {
                            has_unbalanced_arena = true;
                        }
                    }
                    CalleeRef::Value { local: c } => {
                        if resolve_callee(f.id.0, c.0).may_freeze_builtin {
                            has_indirect_publish = true;
                        }
                    }
                    _ => {}
                },
                _ => {}
            }
        }
        if !balanced_arena_bodies.is_empty() {
            arena_info.insert(f.id.0, build_arena_fn_info(f, scan_body));
        }
    }

    if has_unbalanced_arena || has_indirect_publish {
        return FreezeFacts::default();
    }

    let mut may_freeze_classes: BTreeSet<u32> = BTreeSet::new();

    // Pass 2: Classes potentially allocated inside any balanced arena scope, using
    // bounded multi-parameter-class specialization `(fid, Vec<(param_loc, class_id)>)`.
    if !balanced_arena_bodies.is_empty() {
        type ArenaSpec = Vec<(u32, u32)>;
        type ArenaState = (u32, ArenaSpec);
        let mut visited: BTreeSet<ArenaState> = BTreeSet::new();
        let mut specs_per_fn: BTreeMap<u32, usize> = BTreeMap::new();
        let mut queue: VecDeque<ArenaState> = VecDeque::new();
        let mut expanded_wild = false;

        let enqueue = |st: ArenaState,
                       visited: &mut BTreeSet<ArenaState>,
                       specs_per_fn: &mut BTreeMap<u32, usize>,
                       queue: &mut VecDeque<ArenaState>| {
            let (tf, spec) = st;
            let actual = if !spec.is_empty() {
                if visited.contains(&(tf, Vec::new())) {
                    return;
                }
                let cnt = specs_per_fn.get(&tf).copied().unwrap_or(0);
                if cnt >= MAX_ARENA_SPECS {
                    (tf, Vec::new())
                } else {
                    (tf, spec)
                }
            } else {
                (tf, spec)
            };
            if visited.insert(actual.clone()) {
                if !actual.1.is_empty() {
                    *specs_per_fn.entry(tf).or_default() += 1;
                }
                queue.push_back(actual);
            }
        };

        let compute_callee_spec = |target_fid: u32,
                                   recv_cls: Option<u32>,
                                   arg_clss: &[Option<u32>]|
         -> ArenaSpec {
            let Some(tf) = world.funcs.get(&target_fid) else { return Vec::new() };
            let Some(info) = arena_info.get(&target_fid) else { return Vec::new() };
            if info.spec_params.is_empty() {
                return Vec::new();
            }
            let cap = tf.capture_count as usize;
            let try_param = |p_loc: u32, cls_opt: Option<u32>| -> Option<(u32, u32)> {
                let c = cls_opt?;
                if !info.spec_params.contains(&p_loc) {
                    return None;
                }
                if !world.classes.get(&c).is_some_and(|cd| cd.stable) {
                    return None;
                }
                let global_c = recv_sound
                    .proven_local_class
                    .get(&target_fid)
                    .and_then(|m| m.get(&p_loc).copied());
                if global_c == Some(c) {
                    return None;
                }
                Some((p_loc, c))
            };
            let mut priority: Vec<(u32, u32)> = Vec::new();
            let mut others: Vec<(u32, u32)> = Vec::new();
            let arg_base = if tf.takes_this {
                if let Some(tp) = tf.params.get(cap) {
                    if let Some(sp) = try_param(tp.0, recv_cls) {
                        if info.method_recv_params.contains(&sp.0) {
                            priority.push(sp);
                        } else {
                            others.push(sp);
                        }
                    }
                }
                cap + 1
            } else {
                cap
            };
            for (i, &ac) in arg_clss.iter().enumerate() {
                if let Some(p) = tf.params.get(arg_base + i) {
                    if let Some(sp) = try_param(p.0, ac) {
                        if info.method_recv_params.contains(&sp.0) {
                            priority.push(sp);
                        } else {
                            others.push(sp);
                        }
                    }
                }
            }
            let mut out = priority;
            for sp in others {
                if out.len() >= 3 {
                    break;
                }
                out.push(sp);
            }
            out.sort_unstable();
            out
        };

        // Track fields that may hold a builtin constructor (`Array`, `TypedArray`, `JSON`, `globalThis`)
        // so dynamic `.from` / `.parse` / `.stringify` on plain user objects (like `Buffer.from`) do not
        // spuriously treat non-callback arguments as `Array.from(x, mapFn)` callbacks.
        let mut builtin_ctor_fields: BTreeSet<u32> = BTreeSet::new();
        let mut builtin_ctor_globals: BTreeSet<u32> = BTreeSet::new();
        let mut builtin_ctor_locals: BTreeMap<u32, BTreeSet<u32>> = BTreeMap::new();
        {
            let is_builtin_ctor_load = |b: &str| {
                b == "globalThis"
                    || b.starts_with("globalobj.")
                    || b.starts_with("globalref.")
                    || b.starts_with("protoobj.")
            };
            for f in &world.program.functions {
                let mut flat = Vec::new();
                flatten_inst(&f.body, &mut flat);
                let mut locs = BTreeSet::new();
                for inst in &flat {
                    match inst {
                        Inst::LoadBuiltinFn { dst, builtin } if is_builtin_ctor_load(builtin) => {
                            locs.insert(dst.0);
                        }
                        Inst::Call { dst: Some(d), .. }
                        | Inst::CallSpread { dst: Some(d), .. }
                        | Inst::CallBuiltin { dst: Some(d), .. }
                        | Inst::CallBuiltinStatic { dst: Some(d), .. }
                        | Inst::LoadElem { dst: d, .. }
                        | Inst::LoadFieldDynamic { dst: d, .. }
                        | Inst::NewDynamic { dst: d, .. } => {
                            locs.insert(d.0);
                        }
                        _ => {}
                    }
                }
                if !locs.is_empty() {
                    builtin_ctor_locals.insert(f.id.0, locs);
                }
            }
            for _ in 0..8 {
                let mut changed = false;
                for f in &world.program.functions {
                    let mut flat = Vec::new();
                    flatten_inst(&f.body, &mut flat);
                    let locs = builtin_ctor_locals.entry(f.id.0).or_default();
                    for inst in flat {
                        match inst {
                            Inst::Copy { dst, src } => {
                                if locs.contains(&src.0) && locs.insert(dst.0) {
                                    changed = true;
                                }
                            }
                            Inst::StoreField { field, src, .. } => {
                                if locs.contains(&src.0) && builtin_ctor_fields.insert(field.0) {
                                    changed = true;
                                }
                            }
                            Inst::LoadField { dst, field, .. } => {
                                if builtin_ctor_fields.contains(&field.0) && locs.insert(dst.0) {
                                    changed = true;
                                }
                            }
                            Inst::StoreGlobal { gref, src } => {
                                if locs.contains(&src.0) && builtin_ctor_globals.insert(gref.0) {
                                    changed = true;
                                }
                            }
                            Inst::LoadGlobal { dst, gref } => {
                                if builtin_ctor_globals.contains(&gref.0) && locs.insert(dst.0) {
                                    changed = true;
                                }
                            }
                            Inst::BinOp { dst, op, lhs, rhs }
                                if matches!(op.as_str(), "&&" | "||" | "??" | ",") =>
                            {
                                if (locs.contains(&lhs.0) || locs.contains(&rhs.0)) && locs.insert(dst.0) {
                                    changed = true;
                                }
                            }
                            _ => {}
                        }
                    }
                }
                if !changed {
                    break;
                }
            }
        }
        let may_be_builtin_ctor = |fid: u32, loc: u32| -> bool {
            builtin_ctor_locals
                .get(&fid)
                .is_some_and(|s| s.contains(&loc))
        };
        for &fid in balanced_arena_bodies.keys() {
            enqueue((fid, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
        }

        while let Some((fid, spec)) = queue.pop_front() {
            let Some(info) = arena_info.get(&fid) else { continue };
            let local_cls = |loc: u32| -> Option<u32> {
                if let Some(&pl) = info.param_alias.get(&loc) {
                    if let Some(&(_, sc)) = spec.iter().find(|&&(p, _)| p == pl) {
                        return Some(sc);
                    }
                }
                if let Some(&c) = info.alloc_class.get(&loc) {
                    return Some(c);
                }
                recv_sound.proven_local_class.get(&fid).and_then(|m| m.get(&loc).copied())
            };
            let garnet_locs = garnet_namespace_locs(info.scan_body);
            let mut flat = Vec::new();
            flatten_inst(info.scan_body, &mut flat);

            let trigger_wild = |expanded_wild: &mut bool,
                                visited: &mut BTreeSet<ArenaState>,
                                specs_per_fn: &mut BTreeMap<u32, usize>,
                                queue: &mut VecDeque<ArenaState>| {
                if !*expanded_wild {
                    *expanded_wild = true;
                    let fallback: Vec<u32> = if !wild_funcs.is_empty() {
                        wild_funcs.to_vec()
                    } else {
                        indirect.iter().copied().collect()
                    };
                    for w in fallback {
                        enqueue((w, Vec::new()), visited, specs_per_fn, queue);
                    }
                }
            };

            for inst in flat {
                match inst {
                    Inst::AllocObject { class_id: Some(c), .. } => {
                        may_freeze_classes.insert(c.0);
                    }
                    Inst::NewDynamic { .. } => {
                        for &cid in &world.dynamic_new_ctors {
                            may_freeze_classes.extend(world.below(cid).iter().copied());
                        }
                    }
                    Inst::LoadField { obj, field, .. } => {
                        if let Some(gs) = world.getter_fields.get(&field.0) {
                            let oc = local_cls(obj.0);
                            for g in matching_accessor_targets(
                                world,
                                gs,
                                oc,
                                dyn_acc_fields.contains(&field.0),
                            ) {
                                let cspec = compute_callee_spec(g, oc, &[]);
                                enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                            }
                        }
                    }
                    Inst::StoreField { obj, field, src, .. } => {
                        if let Some(ss) = world.setter_fields.get(&field.0) {
                            let oc = local_cls(obj.0);
                            let sc = local_cls(src.0);
                            for s in matching_accessor_targets(
                                world,
                                ss,
                                oc,
                                dyn_acc_fields.contains(&field.0),
                            ) {
                                let cspec = compute_callee_spec(s, oc, &[sc]);
                                enqueue((s, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                            }
                        }
                    }
                    Inst::CallBuiltinStatic { builtin, args, .. }
                    | Inst::CallBuiltin { builtin, args, .. } => {
                        if !builtin_has_no_callback_arg(builtin) {
                            for a in args {
                                let ct = resolve_callee(fid, a.0);
                                for g in ct.funcs {
                                    enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                }
                                if ct.is_wild {
                                    trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                        }
                    }
                    Inst::Call { callee, recv, args, .. } => {
                        let rc = recv.and_then(|r| local_cls(r.0));
                        let acs: Vec<Option<u32>> = args.iter().map(|a| local_cls(a.0)).collect();
                        match callee {
                            CalleeRef::Direct { func } => {
                                let cspec = compute_callee_spec(func.0, rc, &acs);
                                enqueue((func.0, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                            }
                            CalleeRef::Set { funcs } => {
                                for g in funcs {
                                    let cspec = compute_callee_spec(g.0, rc, &acs);
                                    enqueue((g.0, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                            CalleeRef::Method { recv_class, method, recv_stable, method_field } => {
                                let mname =
                                    method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                                if let Some(r) = recv {
                                    if garnet_locs.contains(&r.0)
                                        && matches!(mname, "publish" | "arenaBegin" | "arenaEnd" | "endSharedPhase")
                                    {
                                        continue;
                                    }
                                    if !node_host_patched
                                        && is_node_host(fid, r.0)
                                        && is_pure_node_host_method(mname)
                                    {
                                        continue;
                                    }
                                    if !textcodec_patched
                                        && is_text_codec(fid, r.0)
                                        && matches!(mname, "decode" | "encode")
                                    {
                                        continue;
                                    }
                                    if is_typedarray(fid, r.0)
                                        && !matches!(
                                            mname,
                                            "freeze" | "publish" | "arenaBegin" | "arenaEnd"
                                                | "call" | "apply" | "next" | "return" | "throw"
                                        )
                                    {
                                        if let Some(mf) = method_field {
                                            if let Some(ta_ct) = ta_method_targets(mf.0) {
                                                if !ta_ct.may_freeze_builtin {
                                                    for g in ta_ct.funcs {
                                                        let cspec = compute_callee_spec(g, rc, &acs);
                                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                                    }
                                                    if ta_ct.is_wild {
                                                        trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                                    }
                                                    if matches!(
                                                        mname,
                                                        "map" | "flatMap" | "filter" | "forEach" | "some" | "every"
                                                            | "find" | "findIndex" | "findLast" | "findLastIndex"
                                                            | "reduce" | "reduceRight" | "sort" | "toSorted"
                                                    ) {
                                                        for a in args {
                                                            let ct = resolve_callee(fid, a.0);
                                                            for g in ct.funcs {
                                                                enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                                            }
                                                            if ct.is_wild {
                                                                trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                                            }
                                                        }
                                                    }
                                                    continue;
                                                }
                                            }
                                        }
                                    }
                                }
                                let narrowed = rc.and_then(|c| {
                                    world.method_targets_for_subtree(
                                        c,
                                        method.0,
                                        method_field.map(|mf| mf.0),
                                    )
                                });
                                if let Some(ts) = narrowed {
                                    for g in ts {
                                        let cspec = compute_callee_spec(g, rc, &acs);
                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                    }
                                } else if let Some(ts) = world.callee_method_targets(
                                    recv_class.0,
                                    method.0,
                                    *recv_stable,
                                ) {
                                    for &g in ts {
                                        let cspec = compute_callee_spec(g, rc, &acs);
                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                    }
                                } else {
                                    // Unresolved dynamic method call: soundly enqueue all matching user
                                    // class methods, field-stored functions, getters, generators, and
                                    // higher-order builtin callbacks without falsely expanding non-HO methods.
                                    if let Some(ts) = world.by_name.get(&method.0) {
                                        for &g in ts {
                                            let cspec = compute_callee_spec(g, rc, &acs);
                                            enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                        }
                                    }
                                    if let Some(mf) = method_field {
                                        if let Some(gs) = world.getter_fields.get(&mf.0) {
                                            for &g in gs {
                                                enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                            }
                                        }
                                        let fmt = field_method_targets(mf.0);
                                        for g in fmt.funcs {
                                            let cspec = compute_callee_spec(g, rc, &acs);
                                            enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                        }
                                        if fmt.is_wild {
                                            trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                        }
                                    }
                                    if matches!(mname, "next" | "return" | "throw") {
                                        for &g in all_gen_fns {
                                            enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                        }
                                    }
                                    if matches!(mname, "call" | "apply") {
                                        if let Some(r) = recv {
                                            let rct = resolve_callee(fid, r.0);
                                            for g in rct.funcs {
                                                enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                            }
                                            if rct.is_wild {
                                                trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                            }
                                        } else {
                                            trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                        }
                                    }
                                    let is_ho_builtin = matches!(
                                        mname,
                                        "map" | "flatMap" | "filter" | "forEach" | "some" | "every"
                                            | "find" | "findIndex" | "findLast" | "findLastIndex"
                                            | "reduce" | "reduceRight" | "sort" | "toSorted"
                                            | "replace" | "replaceAll" | ""
                                    ) || (matches!(mname, "from" | "fromAsync" | "parse" | "stringify")
                                        && recv.map_or(true, |r| may_be_builtin_ctor(fid, r.0)));
                                    if is_ho_builtin {
                                        for a in args {
                                            let ct = resolve_callee(fid, a.0);
                                            for g in ct.funcs {
                                                enqueue((g, Vec::new()), &mut visited, &mut specs_per_fn, &mut queue);
                                            }
                                            if ct.is_wild {
                                                trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                            }
                                        }
                                    }
                                }
                            }
                            CalleeRef::Value { local: c } => {
                                let ct = resolve_callee(fid, c.0);
                                for g in ct.funcs {
                                    let cspec = compute_callee_spec(g, rc, &acs);
                                    enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                }
                                if ct.is_wild {
                                    trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                            CalleeRef::Unknown => {
                                trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                            }
                        }
                    }
                    Inst::CallSpread { callee, recv, .. } => {
                        let rc = recv.and_then(|r| local_cls(r.0));
                        match callee {
                            CalleeRef::Direct { func } => {
                                let cspec = compute_callee_spec(func.0, rc, &[]);
                                enqueue((func.0, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                            }
                            CalleeRef::Set { funcs } => {
                                for g in funcs {
                                    let cspec = compute_callee_spec(g.0, rc, &[]);
                                    enqueue((g.0, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                            CalleeRef::Method { recv_class, method, recv_stable, method_field } => {
                                let mname =
                                    method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                                if let Some(r) = recv {
                                    if !node_host_patched
                                        && is_node_host(fid, r.0)
                                        && is_pure_node_host_method(mname)
                                    {
                                        continue;
                                    }
                                    if is_typedarray(fid, r.0)
                                        && !matches!(
                                            mname,
                                            "freeze" | "publish" | "arenaBegin" | "arenaEnd"
                                                | "call" | "apply" | "next" | "return" | "throw"
                                        )
                                    {
                                        if let Some(mf) = method_field {
                                            if let Some(ta_ct) = ta_method_targets(mf.0) {
                                                if !ta_ct.may_freeze_builtin {
                                                    for g in ta_ct.funcs {
                                                        let cspec = compute_callee_spec(g, rc, &[]);
                                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                                    }
                                                    if ta_ct.is_wild {
                                                        trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                                    }
                                                    continue;
                                                }
                                            }
                                        }
                                    }
                                }
                                let narrowed = rc.and_then(|c| {
                                    world.method_targets_for_subtree(
                                        c,
                                        method.0,
                                        method_field.map(|mf| mf.0),
                                    )
                                });
                                if let Some(ts) = narrowed {
                                    for g in ts {
                                        let cspec = compute_callee_spec(g, rc, &[]);
                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                    }
                                } else if let Some(ts) = world.callee_method_targets(
                                    recv_class.0,
                                    method.0,
                                    *recv_stable,
                                ) {
                                    for &g in ts {
                                        let cspec = compute_callee_spec(g, rc, &[]);
                                        enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                    }
                                } else {
                                    trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                            CalleeRef::Value { local: c } => {
                                let ct = resolve_callee(fid, c.0);
                                for g in ct.funcs {
                                    let cspec = compute_callee_spec(g, rc, &[]);
                                    enqueue((g, cspec), &mut visited, &mut specs_per_fn, &mut queue);
                                }
                                if ct.is_wild {
                                    trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                                }
                            }
                            CalleeRef::Unknown => {
                                trigger_wild(&mut expanded_wild, &mut visited, &mut specs_per_fn, &mut queue);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    // Pass 3: Whole-program `publish(...)` / `Object.freeze(...)` reachability.
    if has_publish || has_direct_obj_freeze_nonlit {
        let mut g = PublishGraph::new(world, wild_funcs);
        let mut pub_seeds: Vec<u32> = Vec::new();
        let mut shallow_seeds: Vec<u32> = Vec::new();

        // Give every function's rest_param local a fresh Site origin so stores/copies work.
        for (fidx, f) in world.program.functions.iter().enumerate() {
            if let Some(ri) = f.rest_param {
                if let Some(rp) = f.params.get(ri as usize) {
                    let s = g.alloc_site();
                    let rpn = g.loc(fidx, rp.0);
                    g.val_edge(s, rpn);
                }
            }
        }

        // Only treat exports as external entry points when TSAOT_EXPORTS_INDIRECT=1.
        if std::env::var("TSAOT_EXPORTS_INDIRECT").as_deref() == Ok("1") {
            for exp in &world.program.exports {
                g.wire_callback_fn_with_top(world, exp.0);
            }
        }

        for (fidx, f) in world.program.functions.iter().enumerate() {
            let mut lits = BTreeSet::new();
            literal_defs(&f.body, &mut lits);
            let garnet_locs = garnet_namespace_locs(&f.body);
            let proven_map = recv_sound.proven_local_class.get(&f.id.0);
            let mut flat = Vec::new();
            flatten_inst(&f.body, &mut flat);

            // Also inspect TryCatch catch_var bindings across the body.
            let mut catch_vars = Vec::new();
            collect_catch_vars(&f.body, &mut catch_vars);
            for cv in catch_vars {
                let cvn = g.loc(fidx, cv);
                g.val_edge(NODE_EXC, cvn);
            }

            for inst in flat {
                match inst {
                    Inst::AllocObject { dst, class_id, proto, .. } => {
                        let dn = g.loc(fidx, dst.0);
                        if let Some(c) = class_id {
                            if let Some(cn) = g.class_node(c.0) {
                                g.val_edge(cn, dn);
                            }
                        } else {
                            let s = g.alloc_site();
                            g.val_edge(s, dn);
                        }
                        if let Some(p) = proto {
                            let pn = g.loc(fidx, p.0);
                            g.store_any(dn, pn);
                        }
                    }
                    Inst::AllocArray { dst, .. }
                    | Inst::NewMap { dst }
                    | Inst::NewSet { dst } => {
                        let s = g.alloc_site();
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(s, dn);
                    }
                    Inst::AllocClosure { dst, func, captures, .. } => {
                        let s = g.alloc_site();
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(s, dn);
                        let target_idx = g.fn_id_to_idx.get(&func.0).copied();
                        for (i, cap) in captures.iter().enumerate() {
                            let cn = g.loc(fidx, cap.cell.0);
                            g.store_any(dn, cn);
                            if let Some(tidx) = target_idx {
                                if let Some(p) = world.program.functions[tidx].params.get(i) {
                                    let pn = g.loc(tidx, p.0);
                                    g.val_edge(cn, pn);
                                }
                            }
                        }
                    }
                    Inst::AllocClassValue { dst, class_id, ctor, captures, .. } => {
                        let s = g.alloc_site();
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(s, dn);
                        if let Some(pn) = g.proto_node(*class_id) {
                            g.store_any(dn, pn);
                        }
                        let target_idx = g.fn_id_to_idx.get(&ctor.0).copied();
                        for (i, cap) in captures.iter().enumerate() {
                            let cn = g.loc(fidx, cap.cell.0);
                            g.store_any(dn, cn);
                            if let Some(tidx) = target_idx {
                                if let Some(p) = world.program.functions[tidx].params.get(i) {
                                    let pn = g.loc(tidx, p.0);
                                    g.val_edge(cn, pn);
                                }
                            }
                        }
                    }
                    Inst::Copy { dst, src } => {
                        let sn = g.loc(fidx, src.0);
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(sn, dn);
                    }
                    Inst::ConstructResult { dst, inst, ret } => {
                        let in_n = g.loc(fidx, inst.0);
                        let rn = g.loc(fidx, ret.0);
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(in_n, dn);
                        g.val_edge(rn, dn);
                    }
                    Inst::LoadGlobal { dst, gref } => {
                        let gn = g.global_node(gref.0);
                        let dn = g.loc(fidx, dst.0);
                        g.val_edge(gn, dn);
                    }
                    Inst::StoreGlobal { gref, src } => {
                        let sn = g.loc(fidx, src.0);
                        let gn = g.global_node(gref.0);
                        g.val_edge(sn, gn);
                    }
                    Inst::LoadField { dst, obj, field, .. } => {
                        let dn = g.loc(fidx, dst.0);
                        let on = g.loc(fidx, obj.0);
                        g.load_field(dn, on, field.0);
                        if let Some(gs) = world.getter_fields.get(&field.0) {
                            let oc = proven_map.and_then(|m| m.get(&obj.0).copied());
                            for gf in matching_accessor_targets(
                                world,
                                gs,
                                oc,
                                dyn_acc_fields.contains(&field.0),
                            ) {
                                g.wire_call_target(world, gf, Some(on), &[], Some(dn));
                            }
                        }
                    }
                    Inst::StoreField { obj, field, src, .. } => {
                        let on = g.loc(fidx, obj.0);
                        let sn = g.loc(fidx, src.0);
                        g.store_field(on, field.0, sn);
                        if let Some(ss) = world.setter_fields.get(&field.0) {
                            let oc = proven_map.and_then(|m| m.get(&obj.0).copied());
                            for sf in matching_accessor_targets(
                                world,
                                ss,
                                oc,
                                dyn_acc_fields.contains(&field.0),
                            ) {
                                g.wire_call_target(world, sf, Some(on), &[sn], None);
                            }
                        }
                    }
                    Inst::LoadElem { dst, arr }
                    | Inst::LoadIndex { dst, arr, .. }
                    | Inst::LoadFieldDynamic { dst, obj: arr, .. } => {
                        let dn = g.loc(fidx, dst.0);
                        let an = g.loc(fidx, arr.0);
                        g.load_any(dn, an);
                    }
                    Inst::StoreElem { arr, src }
                    | Inst::StoreIndex { arr, src, .. }
                    | Inst::ArrayPush { arr, src }
                    | Inst::StoreFieldDynamic { obj: arr, src, .. }
                    | Inst::StoreMethod { obj: arr, src, .. } => {
                        let an = g.loc(fidx, arr.0);
                        let sn = g.loc(fidx, src.0);
                        g.store_any(an, sn);
                    }
                    Inst::ArrayPushAll { arr, src } | Inst::ObjectCopyProps { dst: arr, src } => {
                        let an = g.loc(fidx, arr.0);
                        let sn = g.loc(fidx, src.0);
                        g.copy_any(an, sn);
                    }
                    Inst::ArraySlice { dst, arr, .. } | Inst::ObjectRest { dst, src: arr, .. } => {
                        let s = g.alloc_site();
                        let dn = g.loc(fidx, dst.0);
                        let an = g.loc(fidx, arr.0);
                        g.val_edge(s, dn);
                        g.copy_any(dn, an);
                    }
                    Inst::LoadClassProto { dst, class_id } => {
                        if let Some(pn) = g.proto_node(class_id.0) {
                            let dn = g.loc(fidx, dst.0);
                            g.val_edge(pn, dn);
                        }
                    }
                    Inst::StoreProtoMethod { class_id, src, .. } => {
                        if let Some(pn) = g.proto_node(class_id.0) {
                            let sn = g.loc(fidx, src.0);
                            g.store_any(pn, sn);
                        }
                    }
                    Inst::GetProto { dst, obj } => {
                        let dn = g.loc(fidx, dst.0);
                        let on = g.loc(fidx, obj.0);
                        g.load_any(dn, on);
                    }
                    Inst::SetProto { dst, obj, proto } => {
                        let on = g.loc(fidx, obj.0);
                        let pn = g.loc(fidx, proto.0);
                        g.store_any(on, pn);
                        if let Some(d) = dst {
                            let dn = g.loc(fidx, d.0);
                            g.val_edge(on, dn);
                        }
                    }
                    Inst::Return { src } => {
                        if let Some(s) = src {
                            let sn = g.loc(fidx, s.0);
                            let rn = g.ret_node(fidx);
                            g.val_edge(sn, rn);
                        }
                    }
                    Inst::Throw { src } => {
                        let sn = g.loc(fidx, src.0);
                        g.val_edge(sn, NODE_EXC);
                    }
                    Inst::Yield { dst, operand } => {
                        let on = g.loc(fidx, operand.0);
                        g.val_edge(on, NODE_TOP);
                        if let Some(d) = dst {
                            let dn = g.loc(fidx, d.0);
                            g.val_edge(NODE_TOP, dn);
                        }
                    }
                    Inst::Await { dst, operand } => {
                        let on = g.loc(fidx, operand.0);
                        g.val_edge(on, NODE_ASYNC);
                        if let Some(d) = dst {
                            let dn = g.loc(fidx, d.0);
                            g.val_edge(on, dn);
                            g.load_any(dn, on);
                            g.val_edge(NODE_ASYNC, dn);
                        }
                    }
                    Inst::NewDynamic { dst, args, .. } => {
                        let dn = g.loc(fidx, dst.0);
                        let an: Vec<u32> = args.iter().map(|a| g.loc(fidx, a.0)).collect();
                        for &cid in &world.dynamic_new_ctors {
                            for &sub in world.below(cid) {
                                if let Some(cn) = g.class_node(sub) {
                                    g.val_edge(cn, dn);
                                }
                                if let Some(&ctor) = world.ctor_of.get(&sub) {
                                    g.wire_call_target(world, ctor, Some(dn), &an, Some(dn));
                                }
                            }
                        }
                    }
                    Inst::Call { dst, callee, recv, args, .. } => {
                        let dn = dst.map(|d| g.loc(fidx, d.0));
                        let rn = recv.map(|r| g.loc(fidx, r.0));
                        let an: Vec<u32> = args.iter().map(|a| g.loc(fidx, a.0)).collect();
                        match callee {
                            CalleeRef::Direct { func } => {
                                g.wire_call_target(world, func.0, rn, &an, dn);
                            }
                            CalleeRef::Set { funcs } => {
                                for tf in funcs {
                                    g.wire_call_target(world, tf.0, rn, &an, dn);
                                }
                            }
                            CalleeRef::Method { recv_class, method, recv_stable, method_field } => {
                                let mname =
                                    method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                                // Handle `__garnet` runtime namespace directly.
                                if let Some(r) = recv {
                                    if garnet_locs.contains(&r.0) {
                                        if mname == "publish" {
                                            if let Some(&a0) = an.first() {
                                                pub_seeds.push(a0);
                                                if let Some(d) = dn {
                                                    g.val_edge(a0, d);
                                                }
                                            }
                                            continue;
                                        } else if matches!(mname, "arenaBegin" | "arenaEnd" | "endSharedPhase") {
                                            continue;
                                        }
                                    }
                                    if !node_host_patched && is_node_host(f.id.0, r.0) {
                                        if is_pure_node_host_method(mname) {
                                            continue;
                                        }
                                        if mname == "createObject" {
                                            if let Some(d) = dn {
                                                let s = g.alloc_site();
                                                g.val_edge(s, d);
                                                if let Some(&a0) = an.first() {
                                                    g.store_any(d, a0);
                                                }
                                            }
                                            continue;
                                        }
                                        if is_ipc_node_host_method(mname) {
                                            // Route cross-worker IPC through dedicated `NODE_IPC` hub.
                                            if matches!(mname, "postMessage" | "sendToWorker" | "spawnWorker" | "spawnWorkers") {
                                                for &a in &an {
                                                    g.val_edge(a, NODE_IPC);
                                                }
                                            }
                                            if mname == "workerData" {
                                                if let Some(d) = dn {
                                                    g.val_edge(NODE_IPC, d);
                                                }
                                            }
                                            if matches!(mname, "workerHandlers" | "onParentMessage" | "setWorkerStart") {
                                                for a in args {
                                                    let ct = resolve_callee(f.id.0, a.0);
                                                    for &tf in &ct.funcs {
                                                        if let Some(&tidx) = g.fn_id_to_idx.get(&tf) {
                                                            let fdef = &world.program.functions[tidx];
                                                            let cap = fdef.capture_count as usize;
                                                            for pidx in cap..fdef.params.len() {
                                                                let pn = g.loc(tidx, fdef.params[pidx].0);
                                                                g.val_edge(NODE_IPC, pn);
                                                            }
                                                        }
                                                    }
                                                    if ct.is_wild {
                                                        g.val_edge(NODE_IPC, NODE_WILD_ARG);
                                                    }
                                                }
                                            }
                                            continue;
                                        }
                                    }
                                    if !textcodec_patched
                                        && is_text_codec(f.id.0, r.0)
                                        && matches!(mname, "decode" | "encode")
                                    {
                                        continue;
                                    }
                                    if is_typedarray(f.id.0, r.0)
                                        && !matches!(
                                            mname,
                                            "freeze" | "publish" | "arenaBegin" | "arenaEnd"
                                                | "call" | "apply" | "next" | "return" | "throw"
                                        )
                                    {
                                        if let Some(mf) = method_field {
                                            if let Some(ta_ct) = ta_method_targets(mf.0) {
                                                if !ta_ct.may_freeze_builtin {
                                                    for tf in ta_ct.funcs {
                                                        g.wire_call_target(world, tf, rn, &an, dn);
                                                    }
                                                    if ta_ct.is_wild {
                                                        g.wire_wild_call(rn, &an, dn);
                                                    }
                                                    continue;
                                                }
                                            }
                                        }
                                    }
                                }
                                if mname == "publish" && !*recv_stable {
                                    if let Some(&a0) = an.first() {
                                        pub_seeds.push(a0);
                                        if let Some(d) = dn {
                                            g.val_edge(a0, d);
                                        }
                                    }
                                }
                                let narrowed = recv
                                    .and_then(|r| proven_map.and_then(|m| m.get(&r.0).copied()))
                                    .and_then(|c| {
                                        world.method_targets_for_subtree(
                                            c,
                                            method.0,
                                            method_field.map(|mf| mf.0),
                                        )
                                    });
                                if let Some(ts) = narrowed {
                                    for tf in ts {
                                        g.wire_call_target(world, tf, rn, &an, dn);
                                    }
                                } else if let Some(ts) = world.callee_method_targets(
                                    recv_class.0,
                                    method.0,
                                    *recv_stable,
                                ) {
                                    for &tf in ts {
                                        g.wire_call_target(world, tf, rn, &an, dn);
                                    }
                                } else {
                                    g.wire_unknown_call(rn, &an, dn);
                                    for a in args {
                                        g.wire_callback_with_top(
                                            world,
                                            f.id.0,
                                            a.0,
                                            &resolve_callee,
                                        );
                                    }
                                }
                            }
                            CalleeRef::Value { local: c } => {
                                let ct = resolve_callee(f.id.0, c.0);
                                for &tf in &ct.funcs {
                                    g.wire_call_target(world, tf, rn, &an, dn);
                                }
                                if ct.is_wild {
                                    g.wire_wild_call(rn, &an, dn);
                                }
                            }
                            CalleeRef::Unknown => {
                                g.wire_wild_call(rn, &an, dn);
                            }
                        }
                    }
                    Inst::CallSpread { dst, callee, recv, arg_specs } => {
                        let dn = dst.map(|d| g.loc(fidx, d.0));
                        let rn = recv.map(|r| g.loc(fidx, r.0));
                        let wire_unknown_spread = |g: &mut PublishGraph, with_wild: bool| {
                            if let Some(r) = rn {
                                if with_wild {
                                    g.val_edge(r, NODE_WILD_RECV);
                                } else {
                                    g.val_edge(r, NODE_TOP);
                                }
                            }
                            for sp in arg_specs {
                                match sp {
                                    ArgSpec::Single { local: a } => {
                                        let an = g.loc(fidx, a.0);
                                        if with_wild {
                                            g.val_edge(an, NODE_WILD_ARG);
                                        } else {
                                            g.val_edge(an, NODE_TOP);
                                        }
                                    }
                                    ArgSpec::Spread { local: arr } => {
                                        let an = g.loc(fidx, arr.0);
                                        if with_wild {
                                            g.load_any(NODE_WILD_ARG, an);
                                        } else {
                                            g.load_any(NODE_TOP, an);
                                        }
                                    }
                                }
                            }
                            if let Some(d) = dn {
                                if with_wild {
                                    g.val_edge(NODE_WILD_RET, d);
                                } else {
                                    g.val_edge(NODE_TOP, d);
                                }
                            }
                        };
                        match callee {
                            CalleeRef::Direct { func } => {
                                g.wire_call_spread_target(world, func.0, rn, fidx, arg_specs, dn);
                            }
                            CalleeRef::Set { funcs } => {
                                for tf in funcs {
                                    g.wire_call_spread_target(world, tf.0, rn, fidx, arg_specs, dn);
                                }
                            }
                            CalleeRef::Method { recv_class, method, recv_stable, method_field } => {
                                let mname =
                                    method_field.map(|mf| world.field_name(mf.0)).unwrap_or("");
                                if let Some(r) = recv {
                                    if !node_host_patched
                                        && is_node_host(f.id.0, r.0)
                                        && is_pure_node_host_method(mname)
                                    {
                                        continue;
                                    }
                                }
                                let narrowed = recv
                                    .and_then(|r| proven_map.and_then(|m| m.get(&r.0).copied()))
                                    .and_then(|c| {
                                        world.method_targets_for_subtree(
                                            c,
                                            method.0,
                                            method_field.map(|mf| mf.0),
                                        )
                                    });
                                if let Some(ts) = narrowed {
                                    for tf in ts {
                                        g.wire_call_spread_target(
                                            world, tf, rn, fidx, arg_specs, dn,
                                        );
                                    }
                                } else if let Some(ts) = world.callee_method_targets(
                                    recv_class.0,
                                    method.0,
                                    *recv_stable,
                                ) {
                                    for &tf in ts {
                                        g.wire_call_spread_target(
                                            world, tf, rn, fidx, arg_specs, dn,
                                        );
                                    }
                                } else {
                                    wire_unknown_spread(&mut g, false);
                                }
                            }
                            CalleeRef::Value { local: c } => {
                                let ct = resolve_callee(f.id.0, c.0);
                                for &tf in &ct.funcs {
                                    g.wire_call_spread_target(world, tf, rn, fidx, arg_specs, dn);
                                }
                                if ct.is_wild {
                                    wire_unknown_spread(&mut g, true);
                                }
                            }
                            CalleeRef::Unknown => {
                                wire_unknown_spread(&mut g, true);
                            }
                        }
                    }
                    Inst::CallBuiltin { dst, builtin, recv, args } => {
                        let dn = dst.map(|d| g.loc(fidx, d.0));
                        let rn = g.loc(fidx, recv.0);
                        wire_builtin(
                            &mut g,
                            world,
                            f.id.0,
                            fidx,
                            builtin,
                            Some(rn),
                            args,
                            dn,
                            &lits,
                            &mut pub_seeds,
                            &mut shallow_seeds,
                            &resolve_callee,
                            wild_funcs,
                        );
                    }
                    Inst::CallBuiltinStatic { dst, builtin, args } => {
                        let dn = dst.map(|d| g.loc(fidx, d.0));
                        wire_builtin(
                            &mut g,
                            world,
                            f.id.0,
                            fidx,
                            builtin,
                            None,
                            args,
                            dn,
                            &lits,
                            &mut pub_seeds,
                            &mut shallow_seeds,
                            &resolve_callee,
                            wild_funcs,
                        );
                    }
                    Inst::BinOp { dst, op, lhs, rhs } => {
                        if matches!(op.as_str(), "&&" | "||" | "??" | ",") {
                            let ln = g.loc(fidx, lhs.0);
                            let rn = g.loc(fidx, rhs.0);
                            let dn = g.loc(fidx, dst.0);
                            g.val_edge(ln, dn);
                            g.val_edge(rn, dn);
                        }
                    }
                    Inst::Const { .. }
                    | Inst::UnOp { .. }
                    | Inst::ArrayLen { .. }
                    | Inst::StringLen { .. }
                    | Inst::GenericLen { .. }
                    | Inst::HasField { .. }
                    | Inst::HasFieldDynamic { .. }
                    | Inst::DeleteField { .. }
                    | Inst::LoadMethodValue { .. }
                    | Inst::LoadBuiltinFn { .. }
                    | Inst::Print { .. }
                    | Inst::Break { .. }
                    | Inst::Continue { .. }
                    | Inst::TryCatch { .. }
                    | Inst::Loop { .. }
                    | Inst::If { .. } => {}
                }
            }
        }

        // Soundness for custom thenables passed to `await`: any user-defined `then` method
        // or getter may receive an awaited value as `this` and return/resolve via `NODE_ASYNC`.
        for fi in &world.program.fields {
            if fi.name.as_deref() == Some("then") {
                let fmt = field_method_targets(fi.id.0);
                let res_fn = g.alloc_site();
                let rej_fn = g.alloc_site();
                for &tf in &fmt.funcs {
                    g.wire_call_target(world, tf, Some(NODE_ASYNC), &[res_fn, rej_fn], None);
                }
                if fmt.is_wild {
                    g.wire_wild_call(Some(NODE_ASYNC), &[res_fn, rej_fn], None);
                }
                if let Some(gs) = world.getter_fields.get(&fi.id.0) {
                    for &tf in gs {
                        g.wire_call_target(world, tf, Some(NODE_ASYNC), &[], None);
                    }
                }
            }
        }
        for c in &world.program.classes {
            for m in &c.own_methods {
                let mname = m
                    .prop_name
                    .as_deref()
                    .or_else(|| world.funcs.get(&m.func.0).and_then(|f| f.name.as_deref()));
                if mname == Some("then") {
                    let res_fn = g.alloc_site();
                    let rej_fn = g.alloc_site();
                    g.wire_call_target(world, m.func.0, Some(NODE_ASYNC), &[res_fn, rej_fn], None);
                }
            }
        }

        g.solve(&pub_seeds, &shallow_seeds, &mut may_freeze_classes);
    }

    let mut never_frozen_classes: BTreeSet<u32> = BTreeSet::new();
    for c in &world.program.classes {
        if !may_freeze_classes.contains(&c.id.0) {
            never_frozen_classes.insert(c.id.0);
        }
    }

    build_freeze_facts(world, never_frozen_classes)
}

fn collect_catch_vars(block: &[Inst], out: &mut Vec<u32>) {
    for inst in block {
        match inst {
            Inst::TryCatch { try_body, catch_var, catch_body, finally_body } => {
                if let Some(cv) = catch_var {
                    out.push(cv.0);
                }
                collect_catch_vars(try_body, out);
                collect_catch_vars(catch_body, out);
                collect_catch_vars(finally_body, out);
            }
            Inst::Loop { cond_body, body, .. } => {
                collect_catch_vars(cond_body, out);
                collect_catch_vars(body, out);
            }
            Inst::If { then_body, else_body, .. } => {
                collect_catch_vars(then_body, out);
                collect_catch_vars(else_body, out);
            }
            _ => {}
        }
    }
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
