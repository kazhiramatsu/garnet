# Array fields: what a review broke them with (Session 373, not landed)

The change on this branch (docs/receiver_proofs_design.md, "Array fields") reads a class field without the
array test where every store the program shows stores an array. It passed its gates (unit, conformance
914/914 in three modes, tsc-ts's outputs) and measured -1.0 to -1.8% of one thread's instructions, -0.6 to
-0.8% of its cycles. A reviewer that had not written it then crashed it three ways; each program here prints
what V8 prints with `TSAOT_ARRAY_FIELDS=0` and dies of a signal without (run them with
`DT_EXPORT_FLAGS=--strict dt`):

1. **A clone's family found by class name** (`g3_generic_dollar_store.ts`, `g4_generic_same_name.ts`): a
   generic class named `Box$`, or a generic `Box<T>` beside an unrelated `class Box`. The family has to come
   from the exporter (`genClassSpecializations`), not from `Name$...`; or a class that is a clone or has one is
   no candidate.
2. **`params.first()` taken for `this`** (`f1c_capture_record_name.ts`): a constructor with captures has its
   record first (`capture_count`), and a store into the record was counted as the instance's first store.
3. **The receiver's static class taken for proof** (`v*.ts`): a parameter typed `A` is read with no guard, and
   a value of another class reaches it without a cast through a function type (`v5`, `v6`, `v8`), an override
   with a narrower parameter (`v2`), an array's covariance (`v3`, `v1b`), or with a cast between related
   classes (`v4`). Before the change such a read returned whatever sat at the offset and the tested access
   answered for it; with the proof the value is read as an array.

The third is the ground under every typed access, not this change's alone: `p3_function_type_flow.ts` prints
`2 3 3` for V8's `2 1 1` on main (a silent wrong value in a type-sound program), and `p1_param_undefined.ts` is
a SIGSEGV where V8 has a TypeError. Before array fields can come back: the exporter's structural-flow pass
follows function types; a field's proof is kept to classes no other class's instance can stand in for (the
field declared at its hierarchy's root); the two faults above.
