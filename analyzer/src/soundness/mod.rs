//! Whole-program soundness checker for Garnet AOT optimizations.
//!
//! Separates whole-program invariant verification from C emission (`emit_c.rs`)
//! into three focused layers:
//! - [`world`]: Single-pass class/method/ctor/IR index (`WorldAudit`).
//! - [`freeze`]: `Object.freeze`, `__garnet.publish`, and arena freeze audit (`FreezeFacts`).
//! - [`receiver`]: Constructor initialization (`CtorSummary` / `first_stored_fields`),
//!   S2 subclass receiver provenance (`compute_safe_subclasses`), and `HintGuard::Range`
//!   `mu_fields` soundness filter.
//!
//! Every proof produced here corresponds 1-to-1 to runtime assertions under
//! `TSAOT_PROOF_CHECK=1`.

pub mod freeze;
pub mod receiver;
pub mod world;

pub use freeze::{
    audit_object_freeze, balanced_arena_try_body, compute_freeze_facts, CallableTargets,
    FreezeFacts, ObjectFreezeAudit,
};
pub use receiver::{
    compute_safe_subclasses, first_stored_fields, range_mu_candidate_fields, ReceiverSoundness,
};
pub use world::WorldAudit;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::escape_ir::*;
    use std::collections::{BTreeMap, BTreeSet};

    fn empty_program() -> Program {
        Program {
            version: 3,
            strict_type_optimizations: StrictTypeOptimizations::default(),
            closed_receivers: ClosedReceivers { closed: true, reasons: vec![], count: 0 },
            types: vec![],
            fields: vec![
                FieldInfo {
                    id: FieldId(0),
                    name: Some("id".into()),
                    name_units: vec![],
                    declaring_type: TypeId(0),
                },
                FieldInfo {
                    id: FieldId(1),
                    name: Some("items".into()),
                    name_units: vec![],
                    declaring_type: TypeId(0),
                },
                FieldInfo {
                    id: FieldId(2),
                    name: Some("tags".into()),
                    name_units: vec![],
                    declaring_type: TypeId(0),
                },
            ],
            signatures: vec![],
            globals: vec![],
            scopes: vec![],
            bindings: vec![],
            functions: vec![],
            modules: vec![],
            function_modules: BTreeMap::new(),
            exports: vec![],
            site_meta: vec![],
            classes: vec![],
            object_proto_methods: vec![],
            array_proto_methods: vec![],
            promise_proto_methods: vec![],
            map_proto_methods: vec![],
            set_proto_methods: vec![],
            weak_map_proto_methods: vec![],
            weak_set_proto_methods: vec![],
            headers_proto_methods: vec![],
            function_proto_methods: vec![],
            string_proto_methods: vec![],
            regexp_proto_methods: vec![],
            number_proto_methods: vec![],
            boolean_proto_methods: vec![],
            well_known_symbols: vec![],
        }
    }

    fn make_class(id: u32, name: &str, parent: Option<u32>, fields: &[u32]) -> ClassDef {
        ClassDef {
            id: ClassId(id),
            name: Some(name.into()),
            parent: parent.map(ClassId),
            own_methods: vec![],
            own_fields: fields.iter().copied().map(Name).collect(),
            instantiated: true,
            stable: true,
            reasons: vec![],
            field_types: BTreeMap::new(),
            error_proto_kind: None,
            is_internal_ctx: false,
            specialization_of: None,
        }
    }

    fn make_func(
        id: u32,
        name: &str,
        params: &[u32],
        takes_this: bool,
        param_classes: &[(u32, u32)],
        body: Vec<Inst>,
    ) -> Function {
        let mut pc = BTreeMap::new();
        for &(p, c) in param_classes {
            pc.insert(p.to_string(), c);
        }
        Function {
            id: FunctionId(id),
            name: Some(name.into()),
            params: params.iter().copied().map(LocalId).collect(),
            ret: TypeId(0),
            locals: vec![],
            body,
            is_exported: false,
            takes_this,
            is_async: false,
            is_generator: false,
            capture_count: 0,
            rest_param: None,
            param_classes: pc,
            arity: 0,
            has_prototype: false,
            debug_name: None,
            src: None,
        }
    }

    fn store_f(obj: u32, field: u32, src: u32) -> Inst {
        Inst::StoreField {
            obj: LocalId(obj),
            field: FieldId(field),
            src: LocalId(src),
            cls: 0,
            slots: 0,
            sized: false,
            cands: vec![],
        }
    }

    fn call_direct(func: u32, recv: Option<u32>, args: Vec<u32>) -> Inst {
        Inst::Call {
            dst: None,
            callee: CalleeRef::Direct { func: FunctionId(func) },
            recv: recv.map(LocalId),
            args: args.into_iter().map(LocalId).collect(),
            resolved_sig: None,
        }
    }

    fn alloc_obj(dst: u32, cid: u32, site: u32) -> Inst {
        Inst::AllocObject {
            dst: LocalId(dst),
            type_id: TypeId(0),
            site: SiteId(site),
            class_id: Some(ClassId(cid)),
            proto: None,
        }
    }

    fn alloc_arr(dst: u32, site: u32) -> Inst {
        Inst::AllocArray {
            dst: LocalId(dst),
            elem_type: TypeId(0),
            site: SiteId(site),
        }
    }

    #[test]
    fn ctor_summary_scans_past_non_escaping_super_and_stops_on_escaping_super() {
        let mut prog = empty_program();
        // Base (0): field id(0); ChildOk (1 extends 0): field items(1); ChildEsc (2 extends 0): field tags(2)
        prog.classes.push(make_class(0, "Base", None, &[0]));
        prog.classes.push(make_class(1, "ChildOk", Some(0), &[1]));
        prog.classes.push(make_class(2, "ChildEsc", Some(0), &[2]));

        // f0: Base_ctor_ok(this=0, flag=1) { this.id = 1; if (flag) return; }
        let f_base_ok = make_func(
            0,
            "Base_ctor_ok",
            &[0, 1],
            true,
            &[],
            vec![
                Inst::Const { dst: LocalId(2), value: ConstVal::Num { value: 1.0 } },
                store_f(0, 0, 2),
                Inst::If {
                    cond: LocalId(1),
                    then_body: vec![Inst::Return { src: None }],
                    else_body: vec![],
                },
            ],
        );
        // f1: ChildOk_ctor(this=0) { super(this); this.items = []; }
        let f_child_ok = make_func(
            1,
            "ChildOk_ctor",
            &[0],
            true,
            &[],
            vec![call_direct(0, Some(0), vec![]), alloc_arr(2, 1), store_f(0, 1, 2)],
        );
        // f2: Base_ctor_esc(this=0) { this.describe(); } -> escapes `this` via virtual method
        let f_base_esc = make_func(
            2,
            "Base_ctor_esc",
            &[0],
            true,
            &[],
            vec![Inst::Call {
                dst: None,
                callee: CalleeRef::Method {
                    recv_class: ClassId(0),
                    method: Name(0),
                    recv_stable: true,
                    method_field: None,
                },
                recv: Some(LocalId(0)),
                args: vec![],
                resolved_sig: None,
            }],
        );
        // f3: ChildEsc_ctor(this=0) { super_esc(this); this.tags = []; }
        let f_child_esc = make_func(
            3,
            "ChildEsc_ctor",
            &[0],
            true,
            &[],
            vec![call_direct(2, Some(0), vec![]), alloc_arr(2, 2), store_f(0, 2, 2)],
        );
        // f4: main() instantiates ChildOk and ChildEsc
        let f_main = make_func(
            4,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_obj(0, 1, 3),
                call_direct(1, Some(0), vec![]),
                alloc_obj(1, 2, 4),
                call_direct(3, Some(1), vec![]),
            ],
        );
        prog.functions = vec![f_base_ok, f_child_ok, f_base_esc, f_child_esc, f_main];

        let world = WorldAudit::build(&prog, true);
        let first = first_stored_fields(&world, |cid, fid| world.declaring_class(cid, fid).is_some());
        // ChildOk proves BOTH inherited `id(0)` and own `items(1)` past non-escaping super()!
        assert!(first[&1].contains(&0));
        assert!(first[&1].contains(&1));
        // ChildEsc MUST NOT prove `tags(2)` because Base_ctor_esc escaped `this`!
        assert!(!first[&2].contains(&2));
    }

    #[test]
    fn safe_subclasses_accepts_proven_and_rejects_downcast_from_array() {
        let mut prog = empty_program();
        // Safe hierarchy: Root0 (0) -> Sub1 (1)
        // Unsafe hierarchy: Root2 (2) -> Sub3 (3) (receives LoadIndex element into param typed Sub3)
        prog.classes.push(make_class(0, "Root0", None, &[0]));
        prog.classes.push(make_class(1, "Sub1", Some(0), &[1]));
        prog.classes.push(make_class(2, "Root2", None, &[0]));
        prog.classes.push(make_class(3, "Sub3", Some(2), &[1]));

        // f0: use_safe(s: Sub1)
        let f_use_safe = make_func(0, "use_safe", &[0], false, &[(0, 1)], vec![]);
        // f1: use_unsafe(s: Sub3)
        let f_use_unsafe = make_func(1, "use_unsafe", &[0], false, &[(0, 3)], vec![]);
        // f2: main() calls use_safe(new Sub1()) and use_unsafe(arr[0])
        let f_main = make_func(
            2,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_obj(0, 1, 1),
                call_direct(0, None, vec![0]),
                alloc_arr(1, 2),
                Inst::Const { dst: LocalId(2), value: ConstVal::Num { value: 0.0 } },
                Inst::LoadIndex { dst: LocalId(3), arr: LocalId(1), index: LocalId(2), elem: 0 },
                call_direct(1, None, vec![3]),
            ],
        );
        prog.functions = vec![f_use_safe, f_use_unsafe, f_main];

        let world = WorldAudit::build(&prog, true);
        let mut lc_by_fn = BTreeMap::new();
        lc_by_fn.insert(0, BTreeMap::from([(0, 1)]));
        lc_by_fn.insert(1, BTreeMap::from([(0, 3)]));
        lc_by_fn.insert(2, BTreeMap::from([(0, 1)]));

        let rs = compute_safe_subclasses(
            &world,
            &BTreeSet::new(),
            &lc_by_fn,
            |_, _, _, _| None,
            |_, _| true,
        );
        assert!(rs.safe_subclasses.contains(&1), "Sub1 should be proven safe");
        assert!(!rs.safe_subclasses.contains(&3), "Sub3 from LoadIndex must be rejected");
    }

    #[test]
    fn freeze_facts_proves_all_classes_when_no_freeze_triggers() {
        let mut prog = empty_program();
        prog.classes.push(make_class(0, "A", None, &[0]));
        prog.classes.push(make_class(1, "B", Some(0), &[1]));
        prog.functions.push(make_func(0, "main", &[], false, &[], vec![]));

        let world = WorldAudit::build(&prog, true);
        let of = audit_object_freeze(&prog);
        assert!(!of.may_hit_class);
        assert!(!of.indirect);
        let ff = compute_freeze_facts(
            &world,
            &BTreeSet::new(),
            &ReceiverSoundness::default(),
            &BTreeSet::new(),
            of,
            true,
            false,
            false,
            false,
            false,
            false,
            &BTreeMap::new(),
            |_, _| CallableTargets::default(),
            |_, _| false,
            |_, _| false,
            |_, _| false,
            |_| None,
            |_| CallableTargets::default(),
            &[],
            &[],
            false,
        );
        assert!(ff.never_frozen_classes.contains(&0));
        assert!(ff.never_frozen_classes.contains(&1));
        assert!(ff.never_frozen_hierarchies.contains(&0));
        assert!(ff.never_frozen_subtrees.contains(&1));
    }

    #[test]
    fn freeze_facts_publish_reachability_aliasing_and_field_extraction() {
        let mut prog = empty_program();
        // 0: Program (published via checker.program -> must freeze!)
        // 1: Node (stored into aliased Program.items -> must freeze!)
        // 2: Checker (holds Program in field 0, never published itself -> never frozen!)
        // 3: TypeInfo (stored into Checker.items, never published -> never frozen!)
        // 4: Inner (nested extraction a.f1.f2 -> must freeze!)
        // 5: Outer (holds Mid in f1, never published -> never frozen!)
        // 6: Mid (holds Inner in f2, never published -> never frozen!)
        prog.classes.push(make_class(0, "Program", None, &[0, 1]));
        prog.classes.push(make_class(1, "Node", None, &[0]));
        prog.classes.push(make_class(2, "Checker", None, &[0, 1]));
        prog.classes.push(make_class(3, "TypeInfo", None, &[0]));
        prog.classes.push(make_class(4, "Inner", None, &[0]));
        prog.classes.push(make_class(5, "Outer", None, &[1]));
        prog.classes.push(make_class(6, "Mid", None, &[2]));

        let load_f = |dst: u32, obj: u32, field: u32| Inst::LoadField {
            dst: LocalId(dst),
            obj: LocalId(obj),
            field: FieldId(field),
            slots: 0,
            elem: 0,
            cls: 0,
            sized: false,
            cands: vec![],
        };
        let f_main = make_func(
            0,
            "main",
            &[],
            false,
            &[],
            vec![
                // prog = new Program(); alias = prog; alias.items = new Node();
                alloc_obj(0, 0, 1),
                Inst::Copy { dst: LocalId(1), src: LocalId(0) },
                alloc_obj(2, 1, 2),
                store_f(1, 1, 2),
                // checker = new Checker(); checker.id = prog; checker.items = new TypeInfo();
                alloc_obj(3, 2, 3),
                store_f(3, 0, 0),
                alloc_obj(4, 3, 4),
                store_f(3, 1, 4),
                // p = checker.id; publish(p);
                load_f(5, 3, 0),
                Inst::CallBuiltinStatic {
                    dst: None,
                    builtin: "garnet.shared.publish".into(),
                    args: vec![LocalId(5)],
                },
                // outer = new Outer(); mid = new Mid(); mid.tags = new Inner(); outer.items = mid;
                // x = outer.items; y = x.tags; publish(y);
                alloc_obj(6, 5, 5),
                alloc_obj(7, 6, 6),
                alloc_obj(8, 4, 7),
                store_f(7, 2, 8),
                store_f(6, 1, 7),
                load_f(9, 6, 1),
                load_f(10, 9, 2),
                Inst::CallBuiltinStatic {
                    dst: None,
                    builtin: "garnet.shared.publish".into(),
                    args: vec![LocalId(10)],
                },
            ],
        );
        prog.functions.push(f_main);

        let world = WorldAudit::build(&prog, true);
        let of = audit_object_freeze(&prog);
        let ff = compute_freeze_facts(
            &world,
            &BTreeSet::new(),
            &ReceiverSoundness::default(),
            &BTreeSet::new(),
            of,
            true,
            false,
            false,
            false,
            false,
            false,
            &BTreeMap::new(),
            |_, _| CallableTargets::default(),
            |_, _| false,
            |_, _| false,
            |_, _| false,
            |_| None,
            |_| CallableTargets::default(),
            &[],
            &[],
            false,
        );
        assert!(!ff.never_frozen_classes.contains(&0), "Program is published");
        assert!(!ff.never_frozen_classes.contains(&1), "Node reachable via alias of Program");
        assert!(ff.never_frozen_classes.contains(&2), "Checker is never published");
        assert!(ff.never_frozen_classes.contains(&3), "TypeInfo in Checker is never published");
        assert!(!ff.never_frozen_classes.contains(&4), "Inner reachable via nested field extraction");
        assert!(ff.never_frozen_classes.contains(&5), "Outer is never published");
        assert!(ff.never_frozen_classes.contains(&6), "Mid is never published");
    }

    #[test]
    fn safe_subclasses_allows_instanceof_narrowed_downcast_and_rejects_sibling_bivariance() {
        let mut prog = empty_program();
        // Hierarchy 0: Base(0) -> SubA(1), SubB(2)
        // `use_a(x: SubA)` is called ONLY inside `if (p instanceof SubA)` -> safe!
        prog.classes.push(make_class(0, "Base", None, &[0]));
        prog.classes.push(make_class(1, "SubA", Some(0), &[1]));
        prog.classes.push(make_class(2, "SubB", Some(0), &[2]));

        let f_use_a = make_func(0, "use_a", &[0], false, &[(0, 1)], vec![]);
        let f_main = make_func(
            1,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_arr(0, 1),
                Inst::Const { dst: LocalId(1), value: ConstVal::Num { value: 0.0 } },
                Inst::LoadIndex { dst: LocalId(2), arr: LocalId(0), index: LocalId(1), elem: 0 },
                Inst::CallBuiltinStatic {
                    dst: Some(LocalId(3)),
                    builtin: "instanceof.class:1".into(),
                    args: vec![LocalId(2)],
                },
                Inst::If {
                    cond: LocalId(3),
                    then_body: vec![call_direct(0, None, vec![2])],
                    else_body: vec![],
                },
            ],
        );
        prog.functions = vec![f_use_a, f_main];

        let world = WorldAudit::build(&prog, true);
        let lc_by_fn = BTreeMap::from([(0, BTreeMap::from([(0, 1)]))]);
        let rs = compute_safe_subclasses(
            &world,
            &BTreeSet::new(),
            &lc_by_fn,
            |_, _, _, _| None,
            |_, _| true,
        );
        assert!(rs.safe_subclasses.contains(&1), "instanceof-guarded SubA call must be safe");

        // Now add a call passing SubB to use_a(SubA) -> must disqualify SubA and SubB!
        prog.functions[1].body.push(alloc_obj(4, 2, 2));
        prog.functions[1].body.push(call_direct(0, None, vec![4]));
        let world2 = WorldAudit::build(&prog, true);
        let rs2 = compute_safe_subclasses(
            &world2,
            &BTreeSet::new(),
            &lc_by_fn,
            |_, _, _, _| None,
            |_, _| true,
        );
        assert!(!rs2.safe_subclasses.contains(&1), "SubB passed to SubA param must disqualify SubA");
        assert!(!rs2.safe_subclasses.contains(&2), "unsafe sibling disqualifies entire hierarchy");
    }

    #[test]
    fn range_mu_excludes_prototype_getters_methods_and_non_boxed() {
        let mut prog = empty_program();
        prog.fields.push(FieldInfo {
            id: FieldId(3),
            name: Some("toString".into()),
            name_units: vec![],
            declaring_type: TypeId(0),
        });
        prog.fields.push(FieldInfo {
            id: FieldId(4),
            name: Some("expr".into()),
            name_units: vec![],
            declaring_type: TypeId(0),
        });
        let mut cls = make_class(0, "Node", None, &[0, 1, 3, 4]);
        cls.own_methods.push(MethodDef {
            name: Name(10),
            prop_name: Some("items".into()),
            prop_name_units: vec![],
            func: FunctionId(0),
            kind: MethodKind::Getter,
        });
        prog.classes.push(cls);

        let world = WorldAudit::build(&prog, true);
        // field 0 ("id") is non-boxed, field 1 ("items") has a getter, field 3 ("toString") is Object.prototype,
        // field 4 ("expr") is clean boxed!
        let cands = range_mu_candidate_fields(
            &world,
            &BTreeSet::new(),
            &BTreeSet::new(),
            false,
            |_c, fid| fid != 0,
        );
        assert!(!cands.contains(&0));
        assert!(!cands.contains(&1));
        assert!(!cands.contains(&3));
        assert!(cands.contains(&4));
    }
}
