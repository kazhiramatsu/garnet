# Open: the whole-program freeze facts (`TSAOT_FROZEN_ELIDE_V2`, Session 373)

A typed store tests its receiver's frozen bit when the program can freeze an instance at all
(`frozen_tests_on`). The s373-perf branch added whole-program facts that take the test away
(`analyzer/src/soundness/freeze.rs`, the callable flow in `emit_c.rs`): a class whose instances are never
frozen (`never_frozen_classes`), a function that freezes nothing that existed before its call
(`never_freezes`), a parameter, a constructor's `this` and a result that are not frozen.

The facts are not sound as built: the flow they stand on follows what the program spells out, an object
frozen by a route the flow does not model keeps "never frozen", its store goes through, and V8 throws a
TypeError (the module is strict). Each program here is one route.

By default every typed store keeps its test since the review of that branch, and each program here prints
what V8 prints. `TSAOT_FROZEN_CLASSES=1` asks for the class fact alone (`docs/frozen_classes_design.md`),
which the runtime holds the program to and from which the exporter takes every class a freeze's argument type
admits: the programs still print what V8 prints. The flow facts are off; **with them on the programs print
`no throw`**:

    TSAOT_FROZEN_ELIDE_V2=1 ./garnet -o /tmp/x.c tests/open_cases/freeze_elision/seal.ts && /tmp/x

| programs | the route the flow does not model |
|---|---|
| `seal.ts`, `prevext.ts` | the result of a builtin that returns its argument (`Object.freeze(Object.seal(a))`) |
| `from_entries.ts`, `gopds.ts`, `json_reviver.ts`, `ta_from.ts`, `reflect_set_recv.ts`, `acc_reflect_set.ts`, `err_cause_any.ts` | a builtin that hands its argument on: into an object it makes, to a callback, to a setter's receiver, to an Error's cause |
| `hook_tojson.ts`, `hook_tojson_nested.ts`, `hook_toprim.ts`, `hook_tostring_*.ts`, `hook_tostringtag.ts`, `hook_valueof_*.ts`, `fz8_t1.ts` | the `this` of a method the runtime calls by itself: `toJSON`, `Symbol.toPrimitive`, `toString`, `valueOf`, a `Symbol.toStringTag` getter. No call of the program names the method, so its `this` points at nothing and `Object.freeze(this)` freezes nothing |
| `ec02_a2.ts` | a Proxy trap run by `k in proxy` between two stores |
| `fz1_*.ts` | a branch taken for dead: `if (this.m.has("a")) Object.freeze(this.b)`, the map filled through a local before it was stored in the field |
| `fz3_dyn1.ts`, `fz6_ctor1.ts` | a value behind `any` (a field typed `any`, a dynamic call) |
| `ec06_p7.ts` | a freeze at the end of a call chain longer than the fixed point's bound of rounds |

What a sound version of the flow facts needs, in the order the routes above suggest:

1. A method's `this` is every instance of its class and of the classes below it, unless every way to call
   the method is a call the flow sees. A method the runtime can call by itself (the hooks above, an
   accessor, an iterator, a trap) and a method reachable by a computed key or as a value are not such.
2. A builtin the flow has no summary for returns, stores and passes on any of its arguments (the default
   is the conservative one; a summary is what makes a builtin precise).
3. A value of a type that says nothing (`any`, `unknown`, `object`, `{}`, a type parameter) is any object
   of the program.
4. No fact comes out of a fixed point that did not converge, and none out of a branch pruned by another
   analysis's result.

And, unlike the class fact, nothing at run time can check "this function freezes nothing" or "this
parameter is not frozen" for less than the test they replace: they have to be right.
