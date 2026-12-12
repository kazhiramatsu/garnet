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

`TSAOT_PARAM_CLASS_HINTS=1` (emit_c.rs, `local_class_map`) makes a parameter's class a hint, whose accesses
are tested as any other value's of that type: the first three then print what V8 prints, and tsc-ts runs
+1.6 to +2.8% more instructions (+0.7 to +1.0% cycles). `method_on_sibling.ts` needs the test at
the call. The way that costs less is a proof per parameter and per method's `this` (every call passes an
instance: an allocation, a tested value, a proven parameter) with one test at the entry where it fails:
docs/receiver_proofs_design.md, "The ground under a class type".
