# Numbers that are not there

TypeScript gives the type `number` to values that are undefined as the program runs, and says nothing: a key that a
`Record<string, number>` does not have, `xs[i]` past the end, `m.get(k)!`, a field declared `x!: number`, a parameter
that a call through `any` leaves out. garnet keeps a number typed local as a raw double (or an integer), where
undefined becomes NaN. For arithmetic that is right, undefined is NaN there. For everything that looks at the value
it was another value than V8's, silently: `console.log(d.missing)` printed NaN, `d.missing === undefined` was false.

`d["missing"]`, `d[k]` and `xs[i]` were right within the function that reads them: `maybe_undef_numeric_locals` starts at the
instructions that can give undefined, follows copies, and `needs_box_numeric_locals` boxes such a local where something
observes it. Session 381 makes that hold for the whole program.

## Where an unsure number comes from

- a read by name through an index signature (`d.zz`): the exporter marks the load's local (`markIndexSignatureRead`),
  where the receiver's type declares no such property;
- a field without a value (`ClassDef.unset_fields`): declared `x!: number`, or in a project that does not ask for a value, and
  not assigned on every way through the constructor, or read there before it is (`unsetNumberFields`);
- a parameter that is not given;
- a value held boxed whose type says number: `m.get(k)!`, `xs.pop()!`, a type parameter's, an `any`'s.

## Where it goes

`mark_unsure_numbers` (emit_c.rs) sets `Local.nullable_numeric` on every local that such a value can reach:

- the result of a call whose function can hand one back, over the call graph; the result of a call that is not resolved,
  of an `await` and of a `yield` (they come boxed as it is);
- the parameter that a resolved call gives one to;
- the loads of a field, or of a captured variable, that one is stored in. Such a field is no raw double in the object
  either: its `number` tag is taken off the class (`field_types`), so its slot holds a value;
- the parameters of a closure: a value is called with anything;
- the parameters of a method or a constructor, where a call by the method's name or a `new` of a class value gives it an
  unsure argument or too few, or where the method is read as a value. Not always, as for a closure: a constructor that
  stores its numbers is hot, and a boxed parameter costs it a write barrier per field.

It runs twice, before the scalar replacement (which takes a field's representation for the local that replaces it) and
after it (whose inlining makes locals). An unused closure is pruned first: every function declaration makes one.

A function that is called directly and is a value too (`fib(38)`, `[10, 20].map(fib)`) would lose its raw parameters. Where they
would be boxed it gets a clone for the value (`split_value_entries`), and its direct calls stay as they are.

`+x`, and the old value of `x++`, are ToNumber: a copy into a `Local.converted` ends the mark.

## What an observer costs

A marked local that only arithmetic reads stays raw. One that is observed is boxed, which is one xor for a number
(docs/unmasked_pointers_design.md) and the write barrier's test where it is stored. None of the kernels that the KPIs time
changes; 16 of the 102 programs in `benchmarks/` do, by a dozen lines.

## What is left

- A value of another kind behind the type (`"5" as any` in a number) is kept where it is observed, but arithmetic that is
  compiled raw reads NaN for a string and for null: `n + 1` is NaN or 6 where V8 says "51".
- A method called by a computed key with too few arguments (`o[k]()`), a field stored by a computed key: not seen.
- A field that a method reads in the constructor before the constructor assigns it is 0 where it is a raw double.

`TSAOT_UNSURE_NUMBERS=0` takes the types' word, `TSAOT_VALUE_ENTRIES=0` makes no clones, `TSAOT_UNSURE_NUMBERS_LOG=1` prints the
counts. Fixtures: `tests/conformance/exhaustive/numbers/absent_*.ts`; random programs: `scripts/fuzz/run.sh absent`.
