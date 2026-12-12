# Open: what stands behind a class type (Session 373)

A typed access reads the class's layout out of its receiver. Two kinds of receiver are not tested at all: a
parameter typed with a class (the exporter's `paramClasses`, the annotation) and the `this` of a call the
compiler resolved by the receiver's static type. The exporter's structural flows (`class_extract.ts`, pass 3)
make a class unstable when a value from outside its hierarchy can reach its type; a value from inside the
hierarchy, a sibling's instance, reaches it without a cast (an array's covariance, an override's narrower
parameter) or with one that is wrong for a value. The programs here print something else than V8 today (run
them with `DT_EXPORT_FLAGS=--strict dt`). Undefined and null, which reach the type through `!` or an index
past the end, are no longer among them: they throw as V8 does (`classes/nullish_typed_receivers.ts`,
Session 373 (15)).

| program | route | V8 | garnet |
|---|---|---|---|
| `wrong_downcast_to_parameter.ts` | `head(p as A)`, `p` a sibling | `2:a,1:undefined,` | `2:a,3:7,` |
| `override_narrower_parameter.ts` | no cast: `Sub.m(x: A)` over `Base.m(x: P)` | `1:undefined,2:a;...` | `3:7,2:a;...` |
| `array_alias_to_parameter.ts` | no cast: an `A[]` written through a `P[]` alias | `2:a,2;1:undefined,1;` | `2:a,2;3:7,1;` |
| `method_on_sibling.ts` | no cast: `a.show()` on a sibling in an `A[]` | `2:a;TypeError;` | `2:a;3:7;` |

The three `same_layout_*.ts` are the same routes with layouts that agree (the sibling has a field of the
same name at the same offset): they print what V8 prints today, by the layouts' luck, and the proof-check
build reports each. They were the first review's programs against array fields, which read the sibling's
field as an array and faulted; a field a subclass declares is no array field since (the root rule).

`TSAOT_PARAM_CLASS_HINTS=1` (emit_c.rs, `local_class_map`) makes a parameter's class a hint, whose accesses
are tested as any other value's of that type: the first three then print what V8 prints, and tsc-ts runs
+1.6 to +2.8% more instructions (+0.7 to +1.0% cycles). `method_on_sibling.ts` needs the test at
the call. The way that costs less is a proof per parameter and per method's `this` (every call passes an
instance: an allocation, a tested value, a proven parameter) with one test at the entry where it fails:
docs/receiver_proofs_design.md, "The ground under a class type".

## More, from the second review of array fields (Session 373 (16))

| program | route | V8 | garnet |
|---|---|---|---|
| `sibling_store_past_the_end.ts` | `setG5(keep[i] as A, v)`, a smaller sibling: the store of a field A declares lands past the sibling's end, in the next cell | `3 1;3 1;` | wrong values without array fields, a fault with them (the neighbour's proven field is overwritten) |
| `sibling_store_past_the_end_no_cast.ts` | the same through an `A[]` aliased as `P[]` | `3;3;` | `7;7;` without, a fault with |
| `overload_answers_class.ts` | an overload answering `A` over an implementation of `A \| Plain` | `2 1 1` | `2 0 0` |
| `in_narrowing_and_guard.ts` | `"items" in x`, a type guard's false branch | `2 33 33` | `2 0 0` |
| `generic_load_as_T.ts` | `load<T>(text): T { return JSON.parse(text) as T }` with a class for `T`; `tuple.reverse()` | `2 3 3 3 3` | `2 0 0 0 0` |
| `generic_load_push.ts` | the same with a push | works | a TypeError |
| `this_parameter_thisArg.ts` | a `this: P` function with a `thisArg` | `11,21` | `10,20` |

The first two are why "a field the root declares is safe from a sibling" holds for reads only: a sibling's
instance is smaller than the class the code writes through, and a store through an untested parameter (or
`this`) of a field declared below the root writes outside it. That is memory another object owns, on main
too. It closes with the parameters' and receivers' class tests (docs/receiver_proofs_design.md, "The ground
under a class type"), not with anything array fields can do.
