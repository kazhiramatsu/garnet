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
    audit_object_freeze, audit_private_map_keys, balanced_arena_try_body, compute_freeze_facts,
    dead_map_has_if_ptrs, CallableTargets, FreezeFacts, ObjectFreezeAudit, PrivateMapKeyAudit,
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
            loose_contents: 0, unsure_properties: Vec::new(),
            library_modules: Vec::new(), library_init_locals: Vec::new(), class_types_proved: false,
            freeze_args: None,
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
            unset_fields: Vec::new(),
            closed_type: true,
            required_members: None,
            id: ClassId(id),
            name: Some(name.into()),
            parent: parent.map(ClassId),
            own_methods: vec![],
            own_fields: fields.iter().copied().map(Name).collect(),
            instantiated: true,
            stable: true,
            reasons: vec![],
            field_types: BTreeMap::new(),
            compact_fields: Default::default(),
            compact_objects: Default::default(),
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
            receiver: None,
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
                receiver: None,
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
            &PrivateMapKeyAudit::default(),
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
            &PrivateMapKeyAudit::default(),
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

    fn run_freeze_facts(prog: &Program, has_proto_mutation: bool) -> FreezeFacts {
        let world = WorldAudit::build(prog, true);
        let of = audit_object_freeze(prog);
        compute_freeze_facts(
            &world,
            &BTreeSet::new(),
            &ReceiverSoundness::default(),
            &BTreeSet::new(),
            of,
            true,
            has_proto_mutation,
            false,
            false,
            false,
            false,
            &BTreeMap::new(),
            &PrivateMapKeyAudit::default(),
            |_, _| CallableTargets::default(),
            |_, _| false,
            |_, _| false,
            |_, _| false,
            |_| None,
            |_| CallableTargets::default(),
            &[],
            &[],
            false,
        )
    }

    fn load_f(dst: u32, obj: u32, field: u32) -> Inst {
        Inst::LoadField {
            dst: LocalId(dst),
            obj: LocalId(obj),
            field: FieldId(field),
            slots: 0,
            elem: 0,
            cls: 0,
            sized: false,
            cands: vec![],
        }
    }

    fn publish_inst(arg: u32) -> Inst {
        Inst::CallBuiltinStatic {
            dst: None,
            builtin: "garnet.shared.publish".into(),
            args: vec![LocalId(arg)],
        }
    }

    #[test]
    fn freeze_field_bit_zero_positive_and_negative() {
        // Class 0 (`A`): pure ctor sets `this.id = 4` (bit 2).
        // Class 1 (`B`): pure ctor sets `this.id = 0` (bit 2 clear).
        // `check(x)` publishes `x` only when `(x.id & 4) === 0`.
        let make_base = || {
            let mut prog = empty_program();
            prog.classes.push(make_class(0, "A", None, &[0]));
            prog.classes.push(make_class(1, "B", None, &[0]));
            let ctor_a = make_func(
                0,
                "A_ctor",
                &[0],
                true,
                &[],
                vec![
                    Inst::Const { dst: LocalId(1), value: ConstVal::Num { value: 4.0 } },
                    store_f(0, 0, 1),
                ],
            );
            let ctor_b = make_func(
                1,
                "B_ctor",
                &[0],
                true,
                &[],
                vec![
                    Inst::Const { dst: LocalId(1), value: ConstVal::Num { value: 0.0 } },
                    store_f(0, 0, 1),
                ],
            );
            let check_fn = make_func(
                2,
                "check",
                &[0],
                false,
                &[],
                vec![
                    load_f(1, 0, 0),
                    Inst::Const { dst: LocalId(2), value: ConstVal::Num { value: 4.0 } },
                    Inst::BinOp {
                        dst: LocalId(3),
                        op: "&".into(),
                        lhs: LocalId(1),
                        rhs: LocalId(2),
                    },
                    Inst::Const { dst: LocalId(4), value: ConstVal::Num { value: 0.0 } },
                    Inst::BinOp {
                        dst: LocalId(5),
                        op: "===".into(),
                        lhs: LocalId(3),
                        rhs: LocalId(4),
                    },
                    Inst::If {
                        cond: LocalId(5),
                        then_body: vec![publish_inst(0)],
                        else_body: vec![],
                    },
                ],
            );
            let f_main = make_func(
                3,
                "main",
                &[],
                false,
                &[],
                vec![
                    Inst::AllocClassValue {
                        dst: LocalId(10),
                        class_id: 0,
                        ctor: FunctionId(0),
                        captures: vec![],
                        once: false,
                    },
                    Inst::AllocClassValue {
                        dst: LocalId(11),
                        class_id: 1,
                        ctor: FunctionId(1),
                        captures: vec![],
                        once: false,
                    },
                    alloc_obj(0, 0, 1),
                    call_direct(0, Some(0), vec![]),
                    alloc_obj(1, 1, 2),
                    call_direct(1, Some(1), vec![]),
                    call_direct(2, None, vec![0]),
                    call_direct(2, None, vec![1]),
                ],
            );
            prog.functions = vec![ctor_a, ctor_b, check_fn, f_main];
            prog
        };

        // Positive: bit 2 is never cleared on A -> A is never frozen, B is frozen.
        let prog_ok = make_base();
        let ff_ok = run_freeze_facts(&prog_ok, false);
        assert!(ff_ok.never_frozen_classes.contains(&0), "A must be proven never frozen by FieldBitZero");
        assert!(!ff_ok.never_frozen_classes.contains(&1), "B has bit 2 = 0 and must freeze");

        // Negative A: clearing bit 2 (`a.id = a.id & ~4`) invalidates FieldBitZero on A!
        let mut prog_clr = make_base();
        prog_clr.functions[3].body.extend([
            load_f(20, 0, 0),
            Inst::Const { dst: LocalId(21), value: ConstVal::Num { value: -5.0 } },
            Inst::BinOp {
                dst: LocalId(22),
                op: "&".into(),
                lhs: LocalId(20),
                rhs: LocalId(21),
            },
            store_f(0, 0, 22),
        ]);
        let ff_clr = run_freeze_facts(&prog_clr, false);
        assert!(!ff_clr.never_frozen_classes.contains(&0), "clearing bit 2 must make A freezeable");

        // Negative B: `delete a.id` clears all must-bits on A!
        let mut prog_del = make_base();
        prog_del.functions[3].body.push(Inst::DeleteField {
            dst: None,
            obj: LocalId(0),
            field: FieldId(0),
            method: None,
        });
        let ff_del = run_freeze_facts(&prog_del, false);
        assert!(!ff_del.never_frozen_classes.contains(&0), "DeleteField must clear must-bits on A");

        // Negative C: `Object.defineProperty(a, ...)` clears all must-bits on A!
        let mut prog_def = make_base();
        prog_def.functions[3].body.extend([
            Inst::Const { dst: LocalId(30), value: ConstVal::Str { value: "id".into() } },
            alloc_obj(31, 1, 99),
            Inst::CallBuiltinStatic {
                dst: None,
                builtin: "object.defineProperty".into(),
                args: vec![LocalId(0), LocalId(30), LocalId(31)],
            },
        ]);
        let ff_def = run_freeze_facts(&prog_def, false);
        assert!(
            !ff_def.never_frozen_classes.contains(&0),
            "object.defineProperty must clear must-bits on A"
        );
    }

    #[test]
    fn freeze_not_instance_of_and_is_array_positive_and_negative() {
        let mut prog = empty_program();
        prog.classes.push(make_class(0, "Base", None, &[0]));
        prog.classes.push(make_class(1, "Sub", Some(0), &[1]));
        prog.classes.push(make_class(2, "Plain", None, &[0]));
        // f0: guard_fn(x) { if (x instanceof Sub) return; publish(x); }
        let f_guard = make_func(
            0,
            "guard_fn",
            &[0],
            false,
            &[],
            vec![
                Inst::CallBuiltinStatic {
                    dst: Some(LocalId(1)),
                    builtin: "instanceof.class:1".into(),
                    args: vec![LocalId(0)],
                },
                Inst::If {
                    cond: LocalId(1),
                    then_body: vec![Inst::Return { src: None }],
                    else_body: vec![],
                },
                publish_inst(0),
            ],
        );
        // f1: arr_only(y) { if (Array.isArray(y)) publish(y); }
        let f_arr = make_func(
            1,
            "arr_only",
            &[0],
            false,
            &[],
            vec![
                Inst::CallBuiltinStatic {
                    dst: Some(LocalId(1)),
                    builtin: "array.isArray".into(),
                    args: vec![LocalId(0)],
                },
                Inst::If {
                    cond: LocalId(1),
                    then_body: vec![publish_inst(0)],
                    else_body: vec![],
                },
            ],
        );
        let f_main = make_func(
            2,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_obj(0, 0, 1),
                alloc_obj(1, 1, 2),
                call_direct(0, None, vec![0]),
                call_direct(0, None, vec![1]),
                alloc_obj(2, 2, 3),
                alloc_arr(3, 4),
                call_direct(1, None, vec![2]),
                call_direct(1, None, vec![3]),
            ],
        );
        prog.functions = vec![f_guard, f_arr, f_main];

        // Positive: without prototype mutation, NotInstanceOf excludes Sub and IsArray excludes Plain.
        let ff_ok = run_freeze_facts(&prog, false);
        assert!(!ff_ok.never_frozen_classes.contains(&0), "Base is published and must freeze");
        assert!(ff_ok.never_frozen_classes.contains(&1), "Sub is excluded by NotInstanceOf");
        assert!(ff_ok.never_frozen_classes.contains(&2), "Plain is excluded by Array.isArray");

        // Negative: with prototype mutation, NotInstanceOf must NOT exclude Sub.
        let ff_proto = run_freeze_facts(&prog, true);
        assert!(
            !ff_proto.never_frozen_classes.contains(&1),
            "prototype mutation must disable NotInstanceOf exclusion"
        );
    }

    #[test]
    fn freeze_bool_param_clone_and_dead_branch_pruning() {
        let make_prog = |also_call_dynamic: bool| {
            let mut prog = empty_program();
            prog.classes.push(make_class(0, "PubA", None, &[0]));
            prog.classes.push(make_class(1, "PrivB", None, &[0]));
            prog.classes.push(make_class(2, "PrivC", None, &[0]));
            prog.classes.push(make_class(3, "PubD", None, &[0]));
            // do_pub(x) { publish(x); }
            let f_pub = make_func(0, "do_pub", &[0], false, &[], vec![publish_inst(0)]);
            // helper(a, b, flag) { if (flag) do_pub(a); else do_pub(b); }
            let f_helper = make_func(
                1,
                "helper",
                &[0, 1, 2],
                false,
                &[],
                vec![Inst::If {
                    cond: LocalId(2),
                    then_body: vec![call_direct(0, None, vec![0])],
                    else_body: vec![call_direct(0, None, vec![1])],
                }],
            );
            let mut body = vec![
                alloc_obj(0, 0, 1), // PubA
                alloc_obj(1, 1, 2), // PrivB
                alloc_obj(2, 2, 3), // PrivC
                alloc_obj(3, 3, 4), // PubD
                Inst::Const { dst: LocalId(4), value: ConstVal::Bool { value: true } },
                Inst::Const { dst: LocalId(5), value: ConstVal::Bool { value: false } },
                // Call 1 (flag=true): only `a` (PubA) is published; `b` (PrivB) is dead!
                call_direct(1, None, vec![0, 1, 4]),
                // Call 2 (flag=false): only `b` (PubD) is published; `a` (PrivC) is dead!
                call_direct(1, None, vec![2, 3, 5]),
            ];
            if also_call_dynamic {
                // Unknown boolean arg falls back to the unspecialized body -> both branches fire!
                body.push(load_f(6, 0, 0));
                body.push(call_direct(1, None, vec![2, 1, 6]));
            }
            let f_main = make_func(2, "main", &[], false, &[], body);
            prog.functions = vec![f_pub, f_helper, f_main];
            prog
        };

        let ff_split = run_freeze_facts(&make_prog(false), false);
        assert!(!ff_split.never_frozen_classes.contains(&0), "PubA must freeze on flag=true");
        assert!(!ff_split.never_frozen_classes.contains(&3), "PubD must freeze on flag=false");
        assert!(ff_split.never_frozen_classes.contains(&1), "PrivB else branch must be pruned when flag=true");
        assert!(ff_split.never_frozen_classes.contains(&2), "PrivC then branch must be pruned when flag=false");

        let ff_dyn = run_freeze_facts(&make_prog(true), false);
        assert!(!ff_dyn.never_frozen_classes.contains(&1), "dynamic bool arg must freeze PrivB");
        assert!(!ff_dyn.never_frozen_classes.contains(&2), "dynamic bool arg must freeze PrivC");
    }

    #[test]
    fn freeze_copy_props_field_preserving_and_setter_soundness() {
        let mut prog = empty_program();
        prog.classes.push(make_class(0, "PubA", None, &[0]));
        prog.classes.push(make_class(1, "PrivB", None, &[0]));
        prog.classes.push(make_class(2, "Holder", None, &[0, 1]));
        // Positive: src = new Holder(); src.id = new PubA(); src.items = new PrivB();
        // dst = { ...src }; publish(dst.id) -> PubA freezes, PrivB stays never_frozen!
        let f_main = make_func(
            0,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_obj(0, 2, 1),
                alloc_obj(1, 0, 2),
                alloc_obj(2, 1, 3),
                store_f(0, 0, 1),
                store_f(0, 1, 2),
                Inst::AllocObject {
                    dst: LocalId(3),
                    type_id: TypeId(0),
                    site: SiteId(4),
                    class_id: None,
                    proto: None,
                },
                Inst::ObjectCopyProps { dst: LocalId(3), src: LocalId(0) },
                load_f(4, 3, 0),
                publish_inst(4),
            ],
        );
        prog.functions = vec![f_main];

        let ff_ok = run_freeze_facts(&prog, false);
        assert!(!ff_ok.never_frozen_classes.contains(&0), "PubA copied via field 0 must freeze");
        assert!(
            ff_ok.never_frozen_classes.contains(&1),
            "PrivB on unrelated field 1 must remain never_frozen through ObjectCopyProps"
        );

        // Negative: assigning into a class target with a mutating setter on field 1 must freeze PrivB!
        let mut prog_setter = prog.clone();
        let mut dst_cls = make_class(3, "SetterDst", None, &[0]);
        dst_cls.own_methods.push(MethodDef {
            name: Name(10),
            prop_name: Some("items".into()),
            prop_name_units: vec![],
            func: FunctionId(1),
            kind: MethodKind::Setter,
        });
        prog_setter.classes.push(dst_cls);
        let f_setter = make_func(1, "set_items", &[0, 1], true, &[], vec![publish_inst(1)]);
        prog_setter.functions[0].body.extend([
            alloc_obj(5, 3, 5),
            Inst::CallBuiltinStatic {
                dst: None,
                builtin: "object.assign".into(),
                args: vec![LocalId(5), LocalId(0)],
            },
        ]);
        prog_setter.functions.push(f_setter);
        let ff_set = run_freeze_facts(&prog_setter, false);
        assert!(
            !ff_set.never_frozen_classes.contains(&1),
            "object.assign triggering a class setter must freeze PrivB"
        );
    }

    #[test]
    fn freeze_heap_readonly_getter_and_coercion_soundness() {
        // Test that `ret_param` skips wiring into the callee body ONLY when the callee
        // is truly heap-readonly: a mutating getter OR a mutating `valueOf` coercion in `+`
        // must disqualify heap-readonly so the side effect is wired soundly!
        let make_getter_prog = |getter_publishes: bool| {
            let mut prog = empty_program();
            let mut cls_a = make_class(0, "A", None, &[0]);
            cls_a.own_methods.push(MethodDef {
                name: Name(20),
                prop_name: Some("items".into()),
                prop_name_units: vec![],
                func: FunctionId(0),
                kind: MethodKind::Getter,
            });
            prog.classes.push(cls_a);
            prog.classes.push(make_class(1, "B", None, &[0]));
            let mut getter_body = vec![load_f(1, 0, 0), Inst::Return { src: Some(LocalId(1)) }];
            if getter_publishes {
                getter_body.insert(0, publish_inst(0));
            }
            let f_getter = make_func(0, "get_items", &[0], true, &[], getter_body);
            // id_fn(x) { const _ = x.items; return x; }
            let f_id = make_func(
                1,
                "id_fn",
                &[0],
                false,
                &[],
                vec![load_f(1, 0, 1), Inst::Return { src: Some(LocalId(0)) }],
            );
            let f_main = make_func(
                2,
                "main",
                &[],
                false,
                &[],
                vec![
                    alloc_obj(0, 0, 1),
                    alloc_obj(1, 1, 2),
                    Inst::Call {
                        dst: Some(LocalId(2)),
                        callee: CalleeRef::Direct { func: FunctionId(1) },
                        recv: None,
                        args: vec![LocalId(0)],
                        receiver: None,
                    },
                    Inst::Call {
                        dst: Some(LocalId(3)),
                        callee: CalleeRef::Direct { func: FunctionId(1) },
                        recv: None,
                        args: vec![LocalId(1)],
                        receiver: None,
                    },
                    // Only publish B's return value (l3), NOT A's (l2)!
                    publish_inst(3),
                ],
            );
            prog.functions = vec![f_getter, f_id, f_main];
            prog
        };

        let ff_ro = run_freeze_facts(&make_getter_prog(false), false);
        assert!(ff_ro.never_frozen_classes.contains(&0), "readonly getter keeps A never_frozen");
        assert!(!ff_ro.never_frozen_classes.contains(&1), "published B must freeze");

        let ff_mut = run_freeze_facts(&make_getter_prog(true), false);
        assert!(
            !ff_mut.never_frozen_classes.contains(&0),
            "mutating getter must disqualify heap-readonly and freeze A"
        );

        // Coercion test: `check_after_add(holder, y)` checks `holder.items instanceof B`,
        // evaluates `y + 1`, then reloads `holder.items` and publishes it.
        // - When no mutating coercion hook exists (`coercions_ro == true`), the field guard
        //   survives `y + 1` so `A` stays `never_frozen`.
        // - When a class defines a mutating `valueOf()` (`coercions_ro == false`), `y + 1`
        //   invalidates heap field guards so `A` MUST freeze!
        let make_coerce_prog = |mutating_value_of: bool| {
            let mut prog = empty_program();
            prog.fields.push(FieldInfo {
                id: FieldId(3),
                name: Some("valueOf".into()),
                name_units: vec![],
                declaring_type: TypeId(0),
            });
            prog.classes.push(make_class(0, "A", None, &[0]));
            prog.classes.push(make_class(1, "B", None, &[0]));
            prog.classes.push(make_class(2, "Holder", None, &[1]));
            let mut cls_c = make_class(3, "CoerceObj", None, &[0]);
            if mutating_value_of {
                cls_c.own_methods.push(MethodDef {
                    name: Name(30),
                    prop_name: Some("valueOf".into()),
                    prop_name_units: vec![],
                    func: FunctionId(0),
                    kind: MethodKind::Method,
                });
            }
            prog.classes.push(cls_c);
            let f_value_of = make_func(
                0,
                "valueOf",
                &[0],
                true,
                &[],
                vec![
                    Inst::Const { dst: LocalId(1), value: ConstVal::Num { value: 1.0 } },
                    store_f(0, 0, 1), // heap mutation!
                    Inst::Return { src: Some(LocalId(1)) },
                ],
            );
            // f1: check_after_add(holder=0, y=1)
            let f_check = make_func(
                1,
                "check_after_add",
                &[0, 1],
                false,
                &[],
                vec![
                    load_f(2, 0, 1),
                    Inst::CallBuiltinStatic {
                        dst: Some(LocalId(3)),
                        builtin: "instanceof.class:1".into(),
                        args: vec![LocalId(2)],
                    },
                    Inst::If {
                        cond: LocalId(3),
                        then_body: vec![
                            Inst::Const { dst: LocalId(4), value: ConstVal::Num { value: 1.0 } },
                            Inst::BinOp {
                                dst: LocalId(5),
                                op: "+".into(),
                                lhs: LocalId(1),
                                rhs: LocalId(4),
                            },
                            load_f(6, 0, 1),
                            publish_inst(6),
                        ],
                        else_body: vec![],
                    },
                ],
            );
            let mut main_body = vec![
                alloc_obj(0, 2, 1), // holder
                alloc_obj(1, 0, 2), // A
                alloc_obj(2, 1, 3), // B
                store_f(0, 1, 1),   // holder.items = A
                store_f(0, 1, 2),   // holder.items = B
                alloc_obj(3, 3, 4), // y = new CoerceObj()
                call_direct(1, None, vec![0, 3]),
            ];
            if mutating_value_of {
                // Keep `valueOf` active.
                main_body.push(call_direct(0, Some(3), vec![]));
            }
            let f_main = make_func(2, "main", &[], false, &[], main_body);
            prog.functions = vec![f_value_of, f_check, f_main];
            prog
        };

        let ff_coerce_ok = run_freeze_facts(&make_coerce_prog(false), false);
        assert!(
            ff_coerce_ok.never_frozen_classes.contains(&0),
            "without mutating coercion hooks, field guard survives y + 1 so A stays never_frozen"
        );
        assert!(!ff_coerce_ok.never_frozen_classes.contains(&1), "B is published and must freeze");

        let ff_coerce_mut = run_freeze_facts(&make_coerce_prog(true), false);
        assert!(
            !ff_coerce_mut.never_frozen_classes.contains(&0),
            "mutating valueOf() must invalidate heap field guard across y + 1 so A freezes"
        );
    }

    #[test]
    fn freeze_transitive_param_field_return_and_partial_ret_elem() {
        let mut prog = empty_program();
        prog.classes.push(make_class(0, "PubA", None, &[0]));
        prog.classes.push(make_class(1, "PrivB", None, &[0]));
        prog.classes.push(make_class(2, "Box", None, &[1]));

        // Transitive `param_field_return` wrapper:
        // f0: inner(b) { return b.items; }
        // f1: outer(b) { return inner(b); }
        let f_inner = make_func(
            0,
            "inner",
            &[0],
            false,
            &[],
            vec![load_f(1, 0, 1), Inst::Return { src: Some(LocalId(1)) }],
        );
        let f_outer = make_func(
            1,
            "outer",
            &[0],
            false,
            &[],
            vec![
                Inst::Call {
                    dst: Some(LocalId(1)),
                    callee: CalleeRef::Direct { func: FunctionId(0) },
                    recv: None,
                    args: vec![LocalId(0)],
                    receiver: None,
                },
                Inst::Return { src: Some(LocalId(1)) },
            ],
        );

        // `PartialRetParam::Elem` + `PartialRetLeaf::DirectRet`:
        // f2: pass_or_shared(x) { if (x) return x; return shared; } (partial Direct(Arg(0)))
        // f3: lookup(m, k) { const v = m.get(k); return pass_or_shared(v); }
        let f_pass = make_func(
            2,
            "pass_or_shared",
            &[0],
            false,
            &[],
            vec![
                Inst::If {
                    cond: LocalId(0),
                    then_body: vec![Inst::Return { src: Some(LocalId(0)) }],
                    else_body: vec![],
                },
                alloc_obj(1, 0, 20),
                Inst::Return { src: Some(LocalId(1)) },
            ],
        );
        let f_lookup = make_func(
            3,
            "lookup",
            &[0, 1],
            false,
            &[],
            vec![
                Inst::CallBuiltin {
                    dst: Some(LocalId(2)),
                    recv: LocalId(0),
                    builtin: "map.get".into(),
                    args: vec![LocalId(1)],
                },
                Inst::Call {
                    dst: Some(LocalId(3)),
                    callee: CalleeRef::Direct { func: FunctionId(2) },
                    recv: None,
                    args: vec![LocalId(2)],
                    receiver: None,
                },
                Inst::Return { src: Some(LocalId(3)) },
            ],
        );

        let f_main = make_func(
            4,
            "main",
            &[],
            false,
            &[],
            vec![
                // box_a.items = new PubA(); box_b.items = new PrivB();
                alloc_obj(0, 2, 1),
                alloc_obj(1, 0, 2),
                store_f(0, 1, 1),
                alloc_obj(2, 2, 3),
                alloc_obj(3, 1, 4),
                store_f(2, 1, 3),
                // publish(outer(box_a)); outer(box_b) is NOT published!
                Inst::Call {
                    dst: Some(LocalId(4)),
                    callee: CalleeRef::Direct { func: FunctionId(1) },
                    recv: None,
                    args: vec![LocalId(0)],
                    receiver: None,
                },
                Inst::Call {
                    dst: Some(LocalId(5)),
                    callee: CalleeRef::Direct { func: FunctionId(1) },
                    recv: None,
                    args: vec![LocalId(2)],
                    receiver: None,
                },
                publish_inst(4),
                // pub_map.set("k", new PubA()); priv_map.set("k", new PrivB());
                Inst::NewMap { dst: LocalId(10) },
                Inst::NewMap { dst: LocalId(11) },
                Inst::Const { dst: LocalId(12), value: ConstVal::Str { value: "k".into() } },
                Inst::CallBuiltin {
                    dst: None,
                    recv: LocalId(10),
                    builtin: "map.set".into(),
                    args: vec![LocalId(12), LocalId(1)],
                },
                Inst::CallBuiltin {
                    dst: None,
                    recv: LocalId(11),
                    builtin: "map.set".into(),
                    args: vec![LocalId(12), LocalId(3)],
                },
                Inst::Call {
                    dst: Some(LocalId(13)),
                    callee: CalleeRef::Direct { func: FunctionId(3) },
                    recv: None,
                    args: vec![LocalId(10), LocalId(12)],
                    receiver: None,
                },
                Inst::Call {
                    dst: Some(LocalId(14)),
                    callee: CalleeRef::Direct { func: FunctionId(3) },
                    recv: None,
                    args: vec![LocalId(11), LocalId(12)],
                    receiver: None,
                },
                publish_inst(13),
            ],
        );
        prog.functions = vec![f_inner, f_outer, f_pass, f_lookup, f_main];

        let ff = run_freeze_facts(&prog, false);
        assert!(!ff.never_frozen_classes.contains(&0), "PubA must freeze");
        assert!(
            ff.never_frozen_classes.contains(&1),
            "PrivB must remain never_frozen through transitive param_field_return and PartialRetParam::Elem"
        );

        // Negative: publishing `lookup(priv_map, "k")` MUST freeze PrivB!
        let mut prog_neg = prog;
        prog_neg.functions[4].body.push(publish_inst(14));
        let ff_neg = run_freeze_facts(&prog_neg, false);
        assert!(
            !ff_neg.never_frozen_classes.contains(&1),
            "publishing PartialRetParam::Elem result from priv_map must freeze PrivB"
        );
    }

    #[test]
    fn freeze_array_splice_element_copy_soundness() {
        // `array.splice(start, delCount, itemsArr)` copies elements of `itemsArr` into `arr`,
        // rather than storing `itemsArr` itself as an element of `arr`.
        let mut prog = empty_program();
        prog.classes.push(make_class(0, "Inserted", None, &[0]));
        prog.classes.push(make_class(1, "Sibling", None, &[0]));

        let f_main = make_func(
            0,
            "main",
            &[],
            false,
            &[],
            vec![
                alloc_arr(0, 1), // arr
                alloc_arr(1, 2), // items = [new Inserted()]
                alloc_obj(2, 0, 3),
                Inst::ArrayPush { arr: LocalId(1), src: LocalId(2) },
                Inst::Const { dst: LocalId(3), value: ConstVal::Num { value: 0.0 } },
                // arr.splice(0, 0, items)
                Inst::CallBuiltin {
                    dst: Some(LocalId(4)),
                    recv: LocalId(0),
                    builtin: "array.splice".into(),
                    args: vec![LocalId(3), LocalId(3), LocalId(1)],
                },
                // Publish arr[0] — MUST freeze Inserted (element copied from `items`)!
                Inst::LoadIndex {
                    dst: LocalId(5),
                    arr: LocalId(0),
                    index: LocalId(3),
                    elem: 0,
                },
                publish_inst(5),
                // Empty spliceDrop on a second array with `items2 = []` (holds Sibling only later,
                // wait: `items2` is empty -> `arr2` does NOT hold `items2` itself!).
                alloc_arr(6, 4),  // arr2
                alloc_arr(7, 5),  // empty_items
                Inst::CallBuiltin {
                    dst: None,
                    recv: LocalId(6),
                    builtin: "array.spliceDrop".into(),
                    args: vec![LocalId(3), LocalId(3), LocalId(7)],
                },
                // Even if `arr2` is published, `empty_items` itself was NOT stored into `arr2`,
                // so a Sibling stored into `empty_items` later? Wait: copy_elem is flow-insensitive,
                // so test instead that `arr2` is NOT polluted with `Sibling` from an unrelated array!
                alloc_arr(8, 6),
                alloc_obj(9, 1, 7),
                Inst::ArrayPush { arr: LocalId(8), src: LocalId(9) },
                publish_inst(6),
            ],
        );
        prog.functions = vec![f_main];
        let ff = run_freeze_facts(&prog, false);
        assert!(
            !ff.never_frozen_classes.contains(&0),
            "array.splice must copy elements of items array into receiver so Inserted freezes"
        );
        assert!(
            ff.never_frozen_classes.contains(&1),
            "unrelated Sibling must remain never_frozen"
        );
    }
}
