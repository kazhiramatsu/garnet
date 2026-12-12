# Open: classes (found by the second review of array fields, Session 373 (16); the same with and without them)

| program | what | V8 | garnet |
|---|---|---|---|
| `dynamic_subclass_redeclared_field.ts` | a dynamic subclass (`class D extends Base`, `Base: typeof P`) that redeclares a field with an initializer loses the value (case 5); a redeclaration without an initializer keeps the parent's value (cases 3, 6) | `5 5 5`; a TypeError | `3 3 3`; the parent's value |
| `super_throw_caught.ts` | case 6: a derived constructor that catches its `super()`'s throw yields the partial instance | a ReferenceError | a TypeError at the read |
| `define_accessor_closed.ts` | `Object.defineProperty(instance, field, { get })` through a type that hides the class, in a program of closed receivers | the accessor | an abort: "internal error: a class field deleted in a program compiled with closed receivers" |
| `method_on_the_prototype_object.ts` | `proto.count()` with `const proto: P = P.prototype`, the method reading `this.items.length` | a TypeError | `0` |
| `fresh_instance_fields_in_a_loop.ts` | an instance replaced by scalars (`sroa.rs`) keeps the fields of the loop's round before: a field read before its store answers the last round's value | `106 203 7 6000` | `106 7 7 6000` |

The last one's remedy was tried and taken back: resetting every field scalar where the instance is made
(`Const Undef` at the `AllocObject`) is right and costs `generic_kernel` and `obj_kernel` their budgets (294 ms
against 260 and 290): the scalar of a field the constructor stores at once gets a second definition and is no
number to the analyzer any more. The form to build resets only the fields that the allocation's sequence, and
the constructor it calls, do not store before anything reads them.
