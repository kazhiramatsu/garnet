//! Single-pass whole-program world audit shared by all soundness checkers.
//!
//! Computes class hierarchy indices (`root_of`, `children`, `below_of`),
//! generic specialization families, constructor maps (`ctor_of`, `ctor_class`,
//! `pure_ctors`), method dispatch tables (`by_name`, `by_class`), field metadata,
//! and shared IR traversal helpers once per `Program`.

use crate::escape_ir::{CalleeRef, ClassDef, Function, Inst, LocalId, MethodKind, Program};
use std::collections::{BTreeMap, BTreeSet};

/// Single-pass whole-program structural index used across soundness analyses.
#[allow(dead_code)]
pub struct WorldAudit<'a> {
    pub program: &'a Program,
    pub closed_receivers: bool,
    pub classes: BTreeMap<u32, &'a ClassDef>,
    pub funcs: BTreeMap<u32, &'a Function>,
    /// Method `func_id -> owning class_id`.
    pub fclass: BTreeMap<u32, u32>,
    /// Generic specialization clone `class_id -> generic root class_id`.
    pub family: BTreeMap<u32, u32>,
    /// Generic root `class_id -> specialization clones`.
    pub fam_members: BTreeMap<u32, Vec<u32>>,
    /// `parent class_id -> direct subclasses`.
    pub children: BTreeMap<u32, Vec<u32>>,
    /// `class_id -> root class_id` of its inheritance hierarchy.
    pub root_of: BTreeMap<u32, u32>,
    /// `class_id -> [class_id, ...all descendant subclasses]`.
    pub below_of: BTreeMap<u32, Vec<u32>>,
    /// `class_id -> constructor func_id` from `AllocClassValue`.
    pub ctor_of: BTreeMap<u32, u32>,
    /// Constructor `func_id -> class_id` when the function constructs exactly one class.
    pub ctor_class: BTreeMap<u32, u32>,
    /// Pure class constructors (`ctor_func_id -> class_id`): referenced indirectly
    /// only via `AllocClassValue` (never via `AllocClosure`, `LoadMethodValue`,
    /// `exports`, or a JS-named/symbol/accessor method), so `ts_construct` guarantees
    /// a fresh instance of `class_id` (or a subclass) as `this`.
    pub pure_ctors: BTreeMap<u32, u32>,
    /// Class constructors whose `AllocClassValue` may escape into dynamic construction
    /// (`NewDynamic`, `reflect.construct`, call args, fields, returns, etc.), so their
    /// non-`this` parameters cannot be assumed to come only from direct `new C(...)` sites.
    pub dynamic_new_ctors: BTreeSet<u32>,
    /// The classes of those constructors (`dynamic_new_ctors` holds function ids; the freeze audit walks
    /// classes, and read the function ids as such: a `new K()` of a class value allocated nothing it saw).
    pub dynamic_new_classes: BTreeSet<u32>,
    /// Whether the program contains any dynamic constructor invocation
    /// (`Inst::NewDynamic` or `reflect.construct`).
    pub has_dynamic_new: bool,
    /// Whether the program invokes `JSON.parse` (can materialize arbitrary plain objects).
    pub has_json_parse: bool,
    /// `method_name_id -> all method/accessor func_ids` across all classes.
    pub by_name: BTreeMap<u32, Vec<u32>>,
    /// Narrow closed-world dispatch targets: `(recv_class, method_name_id) -> func_ids`.
    pub by_class: BTreeMap<(u32, u32), Vec<u32>>,
    /// `field_id -> field name` (when named).
    pub field_names: BTreeMap<u32, &'a str>,
    /// `field_id -> class getter func_ids` whose name matches that field.
    pub getter_fields: BTreeMap<u32, Vec<u32>>,
    /// `field_id -> class setter func_ids` whose name matches that field.
    pub setter_fields: BTreeMap<u32, Vec<u32>>,
    /// Field ids whose name matches any class method name (for fallback safety checks).
    pub method_fields: BTreeSet<u32>,
}

impl<'a> WorldAudit<'a> {
    pub fn build(program: &'a Program, closed_receivers: bool) -> Self {
        let classes: BTreeMap<u32, &'a ClassDef> =
            program.classes.iter().map(|c| (c.id.0, c)).collect();
        let funcs: BTreeMap<u32, &'a Function> =
            program.functions.iter().map(|f| (f.id.0, f)).collect();

        let mut fclass: BTreeMap<u32, u32> = BTreeMap::new();
        let mut family: BTreeMap<u32, u32> = BTreeMap::new();
        let mut fam_members: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        let mut children: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        let mut by_name: BTreeMap<u32, Vec<u32>> = BTreeMap::new();

        for c in &program.classes {
            if let Some(p) = c.parent {
                children.entry(p.0).or_default().push(c.id.0);
            }
            if let Some(g) = c.specialization_of {
                family.insert(c.id.0, g.0);
                fam_members.entry(g.0).or_default().push(c.id.0);
            }
            for m in &c.own_methods {
                fclass.insert(m.func.0, c.id.0);
                if matches!(m.kind, MethodKind::Method | MethodKind::Getter | MethodKind::Setter) {
                    by_name.entry(m.name.0).or_default().push(m.func.0);
                }
            }
        }

        let mut root_of: BTreeMap<u32, u32> = BTreeMap::new();
        let mut below_of: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        for c in &program.classes {
            let mut r = c.id.0;
            let mut guard = 0usize;
            while let Some(p) = classes.get(&r).and_then(|cd| cd.parent) {
                r = p.0;
                guard += 1;
                if guard > program.classes.len() {
                    break;
                }
            }
            root_of.insert(c.id.0, r);

            let mut all = vec![c.id.0];
            let mut idx = 0;
            while idx < all.len() {
                if let Some(cs) = children.get(&all[idx]) {
                    all.extend(cs.iter().copied());
                }
                idx += 1;
            }
            below_of.insert(c.id.0, all);
        }

        let mut field_names: BTreeMap<u32, &'a str> = BTreeMap::new();
        let mut fields_by_units: BTreeMap<Vec<u16>, Vec<u32>> = BTreeMap::new();
        for fi in &program.fields {
            if let Some(nm) = fi.name.as_deref() {
                field_names.insert(fi.id.0, nm);
            }
            let units = if !fi.name_units.is_empty() {
                fi.name_units.clone()
            } else if let Some(nm) = fi.name.as_deref() {
                nm.encode_utf16().collect()
            } else {
                continue;
            };
            fields_by_units.entry(units).or_default().push(fi.id.0);
        }

        let wksym_ids: BTreeSet<u32> = program
            .well_known_symbols
            .iter()
            .map(|w| w.name_id.0)
            .collect();
        let mut getter_fields: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        let mut setter_fields: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
        let mut method_fields: BTreeSet<u32> = BTreeSet::new();
        let mut non_ctor_indirect: BTreeSet<u32> = program.exports.iter().map(|id| id.0).collect();

        for c in &program.classes {
            for m in &c.own_methods {
                let prop_units = method_prop_name_units(m);
                if !matches!(m.kind, MethodKind::Method)
                    || prop_units.is_some()
                    || wksym_ids.contains(&m.name.0)
                {
                    non_ctor_indirect.insert(m.func.0);
                }
                if let Some(units) = prop_units {
                    if let Some(fids) = fields_by_units.get(&units) {
                        for &fid in fids {
                            match m.kind {
                                MethodKind::Getter => {
                                    getter_fields.entry(fid).or_default().push(m.func.0);
                                }
                                MethodKind::Setter => {
                                    setter_fields.entry(fid).or_default().push(m.func.0);
                                }
                                MethodKind::Method => {
                                    method_fields.insert(fid);
                                }
                            }
                        }
                    }
                }
            }
        }

        // Single pass over all function bodies for constructors, method call pairs,
        // dynamic `new`, `JSON.parse`, and non-ctor indirect function references.
        let mut ctor_of: BTreeMap<u32, u32> = BTreeMap::new();
        let mut ctor_ids: BTreeSet<u32> = BTreeSet::new();
        let mut has_dynamic_new = false;
        let mut has_json_parse = false;
        let mut method_call_pairs: BTreeSet<(u32, u32, Option<u32>)> = BTreeSet::new();

        for f in &program.functions {
            let mut flat = Vec::new();
            flatten_inst(&f.body, &mut flat);
            for inst in flat {
                match inst {
                    Inst::AllocClassValue { class_id, ctor, .. } => {
                        ctor_of.insert(*class_id, ctor.0);
                        ctor_ids.insert(ctor.0);
                    }
                    Inst::AllocClosure { func, .. } => {
                        non_ctor_indirect.insert(func.0);
                    }
                    Inst::LoadMethodValue { method, .. } => {
                        if let Some(fs) = by_name.get(method) {
                            non_ctor_indirect.extend(fs.iter().copied());
                        }
                    }
                    Inst::NewDynamic { .. } => {
                        has_dynamic_new = true;
                    }
                    Inst::CallBuiltinStatic { builtin, .. } | Inst::CallBuiltin { builtin, .. } => {
                        if builtin == "reflect.construct" {
                            has_dynamic_new = true;
                        } else if builtin == "json.parse" {
                            has_json_parse = true;
                        }
                    }
                    Inst::LoadBuiltinFn { builtin, .. } => {
                        if builtin == "reflect.construct" {
                            has_dynamic_new = true;
                        } else if builtin == "json.parse" {
                            has_json_parse = true;
                        }
                    }
                    Inst::Call {
                        callee:
                            CalleeRef::Method {
                                recv_class,
                                method,
                                recv_stable: true,
                                method_field,
                            },
                        ..
                    }
                    | Inst::CallSpread {
                        callee:
                            CalleeRef::Method {
                                recv_class,
                                method,
                                recv_stable: true,
                                method_field,
                            },
                        ..
                    } if recv_class.0 != u32::MAX => {
                        method_call_pairs.insert((recv_class.0, method.0, method_field.map(|f| f.0)));
                    }
                    _ => {}
                }
            }
        }

        let mut ctor_class: BTreeMap<u32, u32> = BTreeMap::new();
        let mut ctor_twice: BTreeSet<u32> = BTreeSet::new();
        for (&class, &ctor) in &ctor_of {
            if ctor_class.insert(ctor, class).is_some() {
                ctor_twice.insert(ctor);
            }
        }
        ctor_class.retain(|k, _| !ctor_twice.contains(k));

        let mut pure_ctors: BTreeMap<u32, u32> = BTreeMap::new();
        for (&ctor, &cid) in &ctor_class {
            if ctor_ids.contains(&ctor) && !non_ctor_indirect.contains(&ctor) {
                pure_ctors.insert(ctor, cid);
            }
        }

        // Precision audit for `dynamic_new_ctors`: only mark a class constructor when
        // its `AllocClassValue` (or a global/copy holding it) actually escapes beyond
        // static property access (`LoadField`/`StoreField` receiver) and `instanceof.class:*`.
        let dynamic_new_ctors = if !has_dynamic_new {
            BTreeSet::new()
        } else {
            compute_escaped_class_ctors(program)
        };

        // TSAOT_FROZEN_DYNAMIC_NEW=1: every `new K()` of a class value may allocate any class whose value
        // escapes. The audit read the constructors' function ids as class ids here, so such a `new` allocated
        // nothing it saw; read right, it takes 646 of tsc-ts's 681 never-frozen classes away (a node table's
        // `new` in the parser is taken to make every class whose value is held anywhere). The class fact is a
        // guess the runtime checks (emit_c.rs `frozen_class_facts_enabled`): without the knob the guess stays
        // the one that fits the programs it was measured on, and a class made by such a `new` inside an arena
        // or a published graph is refused there, loudly.
        let dynamic_new_classes: BTreeSet<u32> = if std::env::var("TSAOT_FROZEN_DYNAMIC_NEW").as_deref() == Ok("1") {
            dynamic_new_ctors.iter().filter_map(|f| ctor_class.get(f).copied()).collect()
        } else {
            BTreeSet::new()
        };
        let by_class = if closed_receivers {
            compute_methods_by_class(program, &classes, &method_call_pairs)
        } else {
            BTreeMap::new()
        };

        Self {
            program,
            closed_receivers,
            classes,
            funcs,
            fclass,
            family,
            fam_members,
            children,
            root_of,
            below_of,
            ctor_of,
            ctor_class,
            pure_ctors,
            dynamic_new_classes,
            dynamic_new_ctors,
            has_dynamic_new,
            has_json_parse,
            by_name,
            by_class,
            field_names,
            getter_fields,
            setter_fields,
            method_fields,
        }
    }

    /// Topmost ancestor of `cid` that declares `field`.
    pub fn declaring_class(&self, cid: u32, field: u32) -> Option<u32> {
        declaring_class(cid, field, &self.classes)
    }

    /// Class `cid` plus all its descendants (`&[cid]` if leaf/unknown).
    pub fn below(&self, cid: u32) -> &[u32] {
        self.below_of.get(&cid).map(Vec::as_slice).unwrap_or(&[])
    }

    /// Whether `sub` is `anc` or a subclass of `anc`.
    pub fn is_subclass_of(&self, sub: u32, anc: u32) -> bool {
        if sub == anc {
            return true;
        }
        let mut cur = self.classes.get(&sub).and_then(|cd| cd.parent).map(|p| p.0);
        let mut guard = 0usize;
        while let Some(c) = cur {
            if c == anc {
                return true;
            }
            cur = self.classes.get(&c).and_then(|cd| cd.parent).map(|p| p.0);
            guard += 1;
            if guard > self.classes.len() {
                break;
            }
        }
        false
    }

    /// Lowest common ancestor of `a` and `b` in the class hierarchy, or `None` if disjoint.
    pub fn lca(&self, a: u32, b: u32) -> Option<u32> {
        if a == b {
            return Some(a);
        }
        if self.root_of.get(&a) != self.root_of.get(&b) {
            return None;
        }
        let mut ancs: BTreeSet<u32> = BTreeSet::new();
        let mut cur = Some(a);
        while let Some(c) = cur {
            if !ancs.insert(c) {
                break;
            }
            cur = self.classes.get(&c).and_then(|cd| cd.parent).map(|p| p.0);
        }
        let mut cur = Some(b);
        while let Some(c) = cur {
            if ancs.contains(&c) {
                return Some(c);
            }
            cur = self.classes.get(&c).and_then(|cd| cd.parent).map(|p| p.0);
        }
        None
    }

    /// Generic family members of `cid` (`[cid, ...specializations]`).
    pub fn family_of(&self, cid: u32) -> Vec<u32> {
        let root = self.family.get(&cid).copied().unwrap_or(cid);
        let mut out = vec![root];
        if let Some(ms) = self.fam_members.get(&root) {
            out.extend(ms.iter().copied());
        }
        out
    }

    /// Resolve possible callee function ids for a `CalleeRef::Method`.
    pub fn callee_method_targets(
        &self,
        recv_class: u32,
        method: u32,
        recv_stable: bool,
    ) -> Option<&[u32]> {
        if recv_stable && self.closed_receivers && recv_class != u32::MAX {
            if let Some(ts) = self.by_class.get(&(recv_class, method)) {
                return Some(ts.as_slice());
            }
        }
        self.by_name.get(&method).map(Vec::as_slice)
    }

    /// Soundly resolve method targets when the receiver is proven to be an instance
    /// of `cid` (or any subclass / generic specialization of `cid`) and prototypes are
    /// unmutated. Returns `None` if any class in the subtree is unstable, has an own
    /// field or getter shadowing `method_field`, or lacks a prototype method `method`.
    pub fn method_targets_for_subtree(
        &self,
        cid: u32,
        method: u32,
        method_field: Option<u32>,
    ) -> Option<Vec<u32>> {
        if !self.closed_receivers {
            return None;
        }
        let root = self
            .classes
            .get(&cid)
            .and_then(|cd| cd.specialization_of)
            .map_or(cid, |g| g.0);
        let mut sub: Vec<u32> = vec![root];
        let mut seen: BTreeSet<u32> = std::iter::once(root).collect();
        let mut idx = 0;
        while idx < sub.len() {
            let cur = sub[idx];
            idx += 1;
            if let Some(cs) = self.children.get(&cur) {
                for &ch in cs {
                    if seen.insert(ch) {
                        sub.push(ch);
                    }
                }
            }
            if let Some(ms) = self.fam_members.get(&cur) {
                for &m in ms {
                    if seen.insert(m) {
                        sub.push(m);
                    }
                }
            }
        }
        let mut impls: BTreeSet<u32> = BTreeSet::new();
        for &k in &sub {
            let kd = self.classes.get(&k)?;
            if !kd.stable {
                return None;
            }
            let mut found: Option<u32> = None;
            let mut cur = Some(k);
            let mut guard = 0usize;
            while let Some(id) = cur {
                let cd = self.classes.get(&id)?;
                if let Some(mf) = method_field {
                    if cd.own_fields.iter().any(|f| f.0 == mf) {
                        return None;
                    }
                }
                if found.is_none() {
                    if let Some(m) = cd.own_methods.iter().find(|m| m.name.0 == method) {
                        if m.kind != MethodKind::Method {
                            return None;
                        }
                        found = Some(m.func.0);
                    }
                }
                cur = cd.parent.map(|p| p.0);
                guard += 1;
                if guard > self.program.classes.len() {
                    return None;
                }
            }
            impls.insert(found?);
        }
        if impls.is_empty() {
            None
        } else {
            Some(impls.into_iter().collect())
        }
    }

    /// Resolve static callee targets of a `CalleeRef`.
    pub fn targets_of(&self, callee: &CalleeRef) -> Vec<u32> {
        match callee {
            CalleeRef::Direct { func } => vec![func.0],
            CalleeRef::Set { funcs } => funcs.iter().map(|f| f.0).collect(),
            CalleeRef::Method { recv_class, method, recv_stable, .. } => self
                .callee_method_targets(recv_class.0, method.0, *recv_stable)
                .map(|s| s.to_vec())
                .unwrap_or_default(),
            _ => Vec::new(),
        }
    }

    pub fn field_name(&self, fid: u32) -> &'a str {
        self.field_names.get(&fid).copied().unwrap_or("")
    }
}

fn method_prop_name_units(m: &crate::escape_ir::MethodDef) -> Option<Vec<u16>> {
    if !m.prop_name_units.is_empty() {
        Some(m.prop_name_units.clone())
    } else {
        m.prop_name.as_deref().map(|s| s.encode_utf16().collect())
    }
}

/// Computes the set of constructor function ids whose `AllocClassValue` can escape
/// beyond static-member lookup/storage (`LoadField`/`StoreField` receiver) and
/// `instanceof.class:*` checks (and therefore could reach `NewDynamic` or `reflect.construct`).
fn compute_escaped_class_ctors(program: &Program) -> BTreeSet<u32> {
    let mut escaped: BTreeSet<u32> = BTreeSet::new();
    let mut global_ctors: BTreeMap<u32, BTreeSet<u32>> = BTreeMap::new();
    let mut local_ctors: Vec<BTreeMap<u32, BTreeSet<u32>>> =
        vec![BTreeMap::new(); program.functions.len()];

    let flat_fns: Vec<Vec<&Inst>> = program
        .functions
        .iter()
        .map(|f| {
            let mut flat = Vec::new();
            flatten_inst(&f.body, &mut flat);
            flat
        })
        .collect();

    fn extend_set(dst: &mut BTreeSet<u32>, src: &BTreeSet<u32>) -> bool {
        let before = dst.len();
        dst.extend(src.iter().copied());
        dst.len() != before
    }

    for _ in 0..8 {
        let mut changed = false;
        for (fidx, flat) in flat_fns.iter().enumerate() {
            let lc = &mut local_ctors[fidx];
            for &inst in flat {
                match inst {
                    Inst::AllocClassValue { dst, ctor, .. } => {
                        if lc.entry(dst.0).or_default().insert(ctor.0) {
                            changed = true;
                        }
                    }
                    Inst::Copy { dst, src } => {
                        if let Some(s) = lc.get(&src.0).cloned() {
                            if extend_set(lc.entry(dst.0).or_default(), &s) {
                                changed = true;
                            }
                        }
                    }
                    Inst::StoreGlobal { gref, src } => {
                        if let Some(s) = lc.get(&src.0) {
                            if extend_set(global_ctors.entry(gref.0).or_default(), s) {
                                changed = true;
                            }
                        }
                    }
                    Inst::LoadGlobal { dst, gref } => {
                        if let Some(s) = global_ctors.get(&gref.0) {
                            if extend_set(lc.entry(dst.0).or_default(), s) {
                                changed = true;
                            }
                        }
                    }
                    // Safe non-constructing uses of a class value:
                    // - reading a static property (`C.FOO`),
                    // - writing a static property (`C.FOO = v`, as long as `v` isn't a class value!),
                    // - `x instanceof C` (`instanceof.class:*`).
                    Inst::LoadField { .. } => {}
                    Inst::StoreField { src, .. } => {
                        if let Some(s) = lc.get(&src.0) {
                            if extend_set(&mut escaped, s) {
                                changed = true;
                            }
                        }
                    }
                    Inst::CallBuiltinStatic { builtin, args, .. }
                        if builtin.starts_with("instanceof.class:") =>
                    {
                        // args[1] is the class constructor value; args[0] is the LHS value.
                        if let Some(a0) = args.first() {
                            if let Some(s) = lc.get(&a0.0) {
                                if extend_set(&mut escaped, s) {
                                    changed = true;
                                }
                            }
                        }
                    }
                    other => {
                        let mut hit = false;
                        any_used_local_shallow(other, &mut |u| {
                            if let Some(s) = lc.get(&u) {
                                if extend_set(&mut escaped, s) {
                                    hit = true;
                                }
                            }
                            false
                        });
                        if hit {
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
    escaped
}

fn compute_methods_by_class(
    program: &Program,
    classes: &BTreeMap<u32, &ClassDef>,
    pairs: &BTreeSet<(u32, u32, Option<u32>)>,
) -> BTreeMap<(u32, u32), Vec<u32>> {
    let mut out: BTreeMap<(u32, u32), Vec<u32>> = BTreeMap::new();
    let mut children: BTreeMap<u32, Vec<u32>> = BTreeMap::new();
    for c in &program.classes {
        if let Some(p) = c.parent {
            children.entry(p.0).or_default().push(c.id.0);
        }
        if let Some(g) = c.specialization_of {
            children.entry(g.0).or_default().push(c.id.0);
        }
    }
    let mut query: BTreeMap<(u32, u32), Vec<u32>> = BTreeMap::new();
    for &(rc, m, mf) in pairs {
        let entry = query.entry((rc, m)).or_default();
        if let Some(f) = mf {
            if !entry.contains(&f) {
                entry.push(f);
            }
        }
    }
    for ((rc, method), mfs) in query {
        let root = classes
            .get(&rc)
            .and_then(|cd| cd.specialization_of)
            .map_or(rc, |g| g.0);
        let mut sub: Vec<u32> = vec![root];
        let mut seen: BTreeSet<u32> = std::iter::once(root).collect();
        let mut idx = 0;
        while idx < sub.len() {
            let cur = sub[idx];
            idx += 1;
            if let Some(cs) = children.get(&cur) {
                for &ch in cs {
                    if seen.insert(ch) {
                        sub.push(ch);
                    }
                }
            }
        }
        let mut ok = true;
        let mut impls: BTreeSet<u32> = BTreeSet::new();
        for &k in &sub {
            let Some(kd) = classes.get(&k) else {
                ok = false;
                break;
            };
            if !kd.stable {
                ok = false;
                break;
            }
            let mut found: Option<u32> = None;
            let mut cur = Some(k);
            while let Some(id) = cur {
                let Some(cd) = classes.get(&id) else {
                    ok = false;
                    break;
                };
                if mfs.iter().any(|mf| cd.own_fields.iter().any(|f| f.0 == *mf)) {
                    ok = false;
                    break;
                }
                if found.is_none() {
                    if let Some(m) = cd
                        .own_methods
                        .iter()
                        .find(|m| m.name.0 == method && m.kind == MethodKind::Method)
                    {
                        found = Some(m.func.0);
                    }
                }
                cur = cd.parent.map(|p| p.0);
            }
            if !ok {
                break;
            }
            if let Some(f) = found {
                impls.insert(f);
            } else {
                ok = false;
                break;
            }
        }
        if ok && !impls.is_empty() {
            out.insert((rc, method), impls.into_iter().collect());
        }
    }
    out
}

/// Topmost ancestor of `c` that declares `field`.
pub fn declaring_class(c: u32, field: u32, classes: &BTreeMap<u32, &ClassDef>) -> Option<u32> {
    let mut decl = None;
    let mut cur = Some(c);
    while let Some(id) = cur {
        let Some(cd) = classes.get(&id) else { break };
        if cd.own_fields.iter().any(|f| f.0 == field) {
            decl = Some(id);
        }
        cur = cd.parent.map(|p| p.0);
    }
    decl
}

/// A method's or constructor's `this` parameter (first parameter after `capture_count` cells).
pub fn this_param(f: &Function) -> Option<&LocalId> {
    f.params.get(f.capture_count as usize)
}

/// The `this` local id of a class method (None for free functions).
pub fn this_local_of(f: &Function, fclass: &BTreeMap<u32, u32>) -> Option<u32> {
    if f.takes_this && fclass.contains_key(&f.id.0) {
        this_param(f).map(|p| p.0)
    } else {
        None
    }
}

/// Flatten nested structured IR blocks into a linear instruction slice list.
pub fn flatten_inst<'a>(block: &'a [Inst], out: &mut Vec<&'a Inst>) {
    for inst in block {
        match inst {
            Inst::Loop { cond_body, body, .. } => {
                flatten_inst(cond_body, out);
                flatten_inst(body, out);
            }
            Inst::If { then_body, else_body, .. } => {
                flatten_inst(then_body, out);
                flatten_inst(else_body, out);
            }
            Inst::TryCatch { try_body, catch_body, finally_body, .. } => {
                flatten_inst(try_body, out);
                flatten_inst(catch_body, out);
                flatten_inst(finally_body, out);
            }
            _ => out.push(inst),
        }
    }
}

/// Collect all local ids defined inside `block` (recursively).
pub fn collect_block_defs(block: &[Inst], out: &mut BTreeSet<u32>) {
    for inst in block {
        match inst {
            Inst::If { then_body, else_body, .. } => {
                collect_block_defs(then_body, out);
                collect_block_defs(else_body, out);
            }
            Inst::Loop { cond_body, body, .. } => {
                collect_block_defs(cond_body, out);
                collect_block_defs(body, out);
            }
            Inst::TryCatch { try_body, catch_var, catch_body, finally_body } => {
                collect_block_defs(try_body, out);
                if let Some(v) = catch_var {
                    out.insert(v.0);
                }
                collect_block_defs(catch_body, out);
                collect_block_defs(finally_body, out);
            }
            _ => {
                if let Some(d) = inst_def_local(inst) {
                    out.insert(d);
                }
            }
        }
    }
}

/// Local id defined by a single flat instruction (if any).
pub fn inst_def_local(inst: &Inst) -> Option<u32> {
    match inst {
        Inst::AllocObject { dst, .. }
        | Inst::AllocArray { dst, .. }
        | Inst::AllocClosure { dst, .. }
        | Inst::Copy { dst, .. }
        | Inst::LoadField { dst, .. }
        | Inst::LoadMethodValue { dst, .. }
        | Inst::LoadBuiltinFn { dst, .. }
        | Inst::AllocClassValue { dst, .. }
        | Inst::NewDynamic { dst, .. }
        | Inst::LoadElem { dst, .. }
        | Inst::LoadGlobal { dst, .. }
        | Inst::Const { dst, .. }
        | Inst::BinOp { dst, .. }
        | Inst::UnOp { dst, .. }
        | Inst::LoadIndex { dst, .. }
        | Inst::ArrayLen { dst, .. }
        | Inst::StringLen { dst, .. }
        | Inst::HasField { dst, .. }
        | Inst::HasFieldDynamic { dst, .. }
        | Inst::GenericLen { dst, .. }
        | Inst::LoadFieldDynamic { dst, .. }
        | Inst::ArraySlice { dst, .. }
        | Inst::ObjectRest { dst, .. }
        | Inst::ObjectCopyProps { dst, .. }
        | Inst::ConstructResult { dst, .. }
        | Inst::LoadClassProto { dst, .. }
        | Inst::GetProto { dst, .. }
        | Inst::NewMap { dst }
        | Inst::NewSet { dst } => Some(dst.0),
        Inst::Call { dst: Some(dst), .. }
        | Inst::Yield { dst: Some(dst), .. }
        | Inst::Await { dst: Some(dst), .. }
        | Inst::DeleteField { dst: Some(dst), .. }
        | Inst::CallSpread { dst: Some(dst), .. }
        | Inst::CallBuiltin { dst: Some(dst), .. }
        | Inst::CallBuiltinStatic { dst: Some(dst), .. }
        | Inst::SetProto { dst: Some(dst), .. } => Some(dst.0),
        _ => None,
    }
}

/// Whether a single flat instruction reads any local matching predicate `pred`.
pub fn any_used_local_shallow(inst: &Inst, pred: &mut impl FnMut(u32) -> bool) -> bool {
    use crate::escape_ir::ArgSpec;
    match inst {
        Inst::AllocObject { proto, .. } => proto.map_or(false, |p| pred(p.0)),
        Inst::AllocClosure { captures, .. } | Inst::AllocClassValue { captures, .. } => {
            captures.iter().any(|c| pred(c.cell.0))
        }
        Inst::Copy { src, .. }
        | Inst::StoreElem { src, .. }
        | Inst::Return { src: Some(src) }
        | Inst::Yield { operand: src, .. }
        | Inst::Await { operand: src, .. }
        | Inst::Throw { src }
        | Inst::StoreGlobal { src, .. }
        | Inst::UnOp { operand: src, .. }
        | Inst::ArrayPush { src, .. }
        | Inst::ArrayPushAll { src, .. }
        | Inst::ObjectRest { src, .. }
        | Inst::ObjectCopyProps { src, .. }
        | Inst::Print { src }
        | Inst::StoreProtoMethod { src, .. }
        | Inst::StoreMethod { src, .. } => pred(src.0),
        Inst::LoadField { obj, .. }
        | Inst::LoadMethodValue { recv: obj, .. }
        | Inst::LoadElem { arr: obj, .. }
        | Inst::ArrayLen { arr: obj, .. }
        | Inst::StringLen { src: obj, .. }
        | Inst::GenericLen { src: obj, .. }
        | Inst::DeleteField { obj, .. }
        | Inst::GetProto { obj, .. }
        | Inst::HasField { obj, .. } => pred(obj.0),
        Inst::StoreField { obj, src, .. } | Inst::SetProto { obj, proto: src, .. } => {
            pred(obj.0) || pred(src.0)
        }
        Inst::StoreFieldDynamic { obj, key, src } => pred(obj.0) || pred(key.0) || pred(src.0),
        Inst::StoreIndex { arr, index, src, .. } => pred(arr.0) || pred(index.0) || pred(src.0),
        Inst::NewDynamic { callee, args, .. } => pred(callee.0) || args.iter().any(|a| pred(a.0)),
        Inst::Call { callee, recv, args, .. } => {
            recv.map_or(false, |r| pred(r.0))
                || matches!(callee, CalleeRef::Value { local } if pred(local.0))
                || args.iter().any(|a| pred(a.0))
        }
        Inst::CallSpread { callee, recv, arg_specs, .. } => {
            recv.map_or(false, |r| pred(r.0))
                || matches!(callee, CalleeRef::Value { local } if pred(local.0))
                || arg_specs.iter().any(|a| match a {
                    ArgSpec::Single { local } | ArgSpec::Spread { local } => pred(local.0),
                })
        }
        Inst::BinOp { lhs, rhs, .. }
        | Inst::LoadIndex { arr: lhs, index: rhs, .. }
        | Inst::HasFieldDynamic { obj: lhs, key: rhs, .. }
        | Inst::LoadFieldDynamic { obj: lhs, key: rhs, .. } => pred(lhs.0) || pred(rhs.0),
        Inst::CallBuiltin { recv, args, .. } => pred(recv.0) || args.iter().any(|a| pred(a.0)),
        Inst::CallBuiltinStatic { args, .. } => args.iter().any(|a| pred(a.0)),
        Inst::If { cond, .. } | Inst::Loop { cond, .. } => pred(cond.0),
        Inst::ConstructResult { inst, ret, .. } => pred(inst.0) || pred(ret.0),
        _ => false,
    }
}
