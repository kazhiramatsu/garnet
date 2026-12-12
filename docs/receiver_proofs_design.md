# Receivers that need no test

Session 373. Kaz, on the table of where one thread's time is: tsc-ts is a program whose types are all
determined, so field accesses that test their receiver are optimization that is missing. This document
is what was measured about that, what is built, and what is left.

## What a struct access tests

A field of a class whose layout is fixed is read at its offset (`((Class7*)ts_obj_ptr(v))->f12`). What
stands before the load is the receiver's guard (`receiver_guard`, emit_c.rs), one of

| the receiver | the guard | its failing side |
|---|---|---|
| `this` in a method, a local of a known class | none | |
| typed as the root of a stable hierarchy | `!ts_is_obj(v)` | undefined or null: the access throws |
| typed as a class below the root | the object test and the class index's interval | another class's instance: the generic access |
| typed as a leaf whose field the cast may have missed | the object test and the prototype | the same |

A store adds the frozen test of the instance (`ts_store_frozen`) in a program that can freeze one.

## Measured (tsc-ts, five projects, one thread)

Of all samples 6.6% are on plain field loads and 3.1% on guarded ones (`scripts/prof_ops.py`): two
thirds of the reads are one instruction already. The guarded ones, by their guard: the object test
alone 2.35%, with a class test 0.75%; by where the receiver came from (the definition of the
receiver's local in its function): a parameter 0.87%, a value read from a field 1.42%, a call's
result 0.64%, an array element 0.14%.

Two measurement builds, unsound, say what there is to gain (`TSAOT_MEASURE_UNGUARDED=1`: every struct
read and store takes its receiver for an instance; with `TSAOT_FROZEN_STORES=0`: no frozen test
either). Both print what the sound build prints on the five projects: no guard fails on them.

| | instructions | cycles |
|---|---|---|
| no receiver guard | -1.8 to -2.7% | -1.4 to -2.2% |
| and no frozen test | -3.1 to -4.0% | -2.6 to -3.1% |

So the receiver tests are two points of one thread and the frozen test one more: real, and not where
the distance to tsrs is (1.8 times its instructions).

## Built: a failing side that does not return

Where the guard is the object test alone, the receiver's position is typed as the root of a stable
hierarchy, and the exporter's flow analysis (`class_extract.ts`, pass 3) lets no value of another
kind be typed as that class: a string passed where a class with a `length` is expected, a cast, an
`any` make the class unstable, and its accesses then take a class test whose failing side is the
generic access. What fails the object test of a stable root is therefore undefined or null (an
element read past the array's end, a `!`, a field not assigned yet), and reading or writing a property
of those throws.

The failing side of such a guard is `ts_get_no_object` / `ts_set_no_object` (ts_rt.h), declared
`TS_RT_NORETURN`. They throw what the generic access throws for undefined and null ("Cannot read
properties of undefined (reading 'x')"), and for a value that is neither, which the analysis says
cannot stand there, a TypeError of their own ("a value typed as an instance of a class is not an
object"): loud, where the generic access would have answered from a primitive's prototype.

That they do not return is the point. After `p.x` the C compiler knows `p` for an object in
everything the test dominates, in the function and in what is inlined into it, and the later accesses
of `p` test nothing. Nothing in the analyzer tracks it; a `try` whose handler is entered after the
throw is not dominated by the test and tests again (the fixture's `twice`).

tsc-ts: 15,948 of 25,344 failing sides. One thread, five rounds: instructions -0.39 to -0.56%, cycles
-0.4 to -1.0%, the binary -1.3%. `TSAOT_GUARD_NORETURN=0` keeps the generic access.

## Arrays: the locals known for one

An element read, a length, an element store and a push each test that their receiver is an array
(`ts_is_indexed_array_fast`: the object test and the cell's kind) before they touch its capacity. The
failing side is a legal program, in the default mode and in the strict one: a string, a typed array, a
Proxy, an array-like behind a cast. It returns, so nothing follows from one test for the next, and the C
compiler cannot keep the kind it read across a call either (the header is memory like any other).

The ceiling, measured with every receiver of an element read and of a length taken for an array
(`-DTSAOT_MEASURE_ARRAY_TRUST` on the C compiler's command line, unsound, a measurement): instructions
-3.2 to -3.7%, cycles -1.7 to -2.3% over the five projects. It is the largest of the tests a typed
access still makes, above the struct accesses' (-1.8 to -2.7%).

Built (`known_array_locals`, emit_c.rs): the locals that hold an array at every use, whatever the
program does. A local is one when

- it is defined once, by an instruction whose result is an array cell and nothing else: the array a
  typed `for..of` walks (`forof.arraySource`: the receiver itself where it is an array, an array made of
  what another iterable yields otherwise), an array literal (`AllocArray`), a copy of such a local;
- and every use of it comes after that definition: later in the definition's own sequence of
  instructions, the bodies those later instructions nest included. A use before it (a loop's second
  round reads what the first defined, its first reads what no instruction wrote), in a branch beside
  it, or in the handler of the `try` it is in, leaves the local tested everywhere.

An array stays an array: a cell's kind never changes. A dictionary array (an accessor element, a
read-only length) keeps the kind and has no capacity, a frozen one keeps its integrity bits: the known
accesses (`ts_array_get_known`, `ts_array_len_known`, `ts_array_set_known`, `ts_array_push_known`) are
the tested ones without their first test, and take the same paths from the capacity test on.

tsc-ts: 2,036 of 4,825 element reads, 2,164 of 5,105 lengths, 1,536 of 2,714 pushes, 719 of 874 element
stores. One thread: instructions -0.60 to -1.05% (the `for..of` sources alone -0.4 to -0.9%), cycles
-0.5 to -0.7% on the two projects measured in quiet rounds (eleven; the compiler and zod), -0.3 to -0.9%
on the others under load. `TSAOT_KNOWN_ARRAYS=0` keeps every test, `TSAOT_KNOWN_ARRAY_LITERALS=0` the
literals'. Fixture: `tests/conformance/exhaustive/arrays/known_array_locals.ts`.

What is left of the ceiling is on arrays that arrive. Measured by where they come from
(`TSAOT_MEASURE_ARRAYS=param|field|call|builtin`, a list; unsound, a measurement: the locals of that origin
taken for arrays), instructions / cycles over the five projects:

| the receiver is | static sites more (reads, lengths, pushes) | instructions | cycles |
|---|---|---|---|
| a field's value | 1,167 / 1,120 / 606 | -1.9 to -2.7% | -0.8 to -1.8% |
| a parameter | 570 / 630 / 183 | -0.4 to -0.8% | -0.2 to -1.0% |
| a call's result | 782 / 846 / 46 | -0.1 to -0.3% | 0 to -0.6% |
| all of them | | -2.6 to -3.2% | -1.3 to -1.9% |

So the fact that matters is a field's: "every store into this field of this class stores an array, or
undefined or null" (`T[] | undefined` is the common type, and a field not yet assigned reads undefined), with
the access then testing only that the value is an object, by a failing side that does not return. The
integer slots are the model (`docs/int32_fields_design.md`, "Store-proven fields": candidates on stable
classes, an optimistic fixpoint that a store refutes, a slot kind the dynamic stores check). What it needs
beyond them: the stores' sources are mostly parameters (`this.slots = slots` in a constructor), module
constants and calls' results, so the parameters', the globals' and the returns' facts have to be in the same
rounds; and a parameter's fact needs every entry (`docs/param_facts_design.md`: a generic entry tests its
arguments and takes the wide entry).

## Array fields (Session 373)

Where the tested accesses' arrays come from, by a profile (`scripts/prof_array_origins.py`, the compiler
project, a build with line tables): the tested accesses are 3.8% of the samples, and 2.2 of them read their
array from a field by a load with no test at all (`this.pages` in a table's method, the checker's working
lists), 0.6 from an element of another array, 0.4 from a parameter, 0.2 from a call's result, 0.1 from a
field under a class test that can fail. So the fact that pays is a field's, read through a load that has no
other side.

**The fact.** A field has a level: `ARR_MAYBE`, it holds an array, undefined or null; `ARR_ALWAYS`, it holds
an array whenever it can be read. A function whose every return is such a value has the level for its
result. `infer_array_facts` (emit_c.rs) finds them by rounds, as the integer slots are found
(`docs/int32_fields_design.md`): the candidates are assumed, a store or a return that does not bear a level
lowers its field or function, and a round that lowers nothing ends it (tsc-ts: eight rounds).

- **Candidates**: a field the program declares an array (the exporter's `array` tag,
  `isArrayValuedType`: an array or tuple type, with or without undefined and null, where every
  instantiation agrees and no store is one the checker does not vouch for, as for the number tags), of a
  stable class that declares it, a plain slot in every class of its family (a specialization clone and its
  generic class run each other's methods through one layout). Not a closure's context.
- **Only in a program with closed receivers** (`docs/closed_receivers_design.md`): elsewhere every typed
  access keeps a side that reads by name, and no read could use a level.
- **A read carries a level only where it reads the field and nothing else** (`direct_only_class`): no guard,
  or a guard whose failing side does not return. A class test that falls to the access by name answers
  from whatever the receiver is, and proves nothing.
- **A store** lowers the field it writes to its source's level: through its class where the store has no
  other side; **by name**, every class's field of that name, where it may land on another object (a class
  test that can fail, a receiver of no class), except on a fresh object literal, which is no instance. In
  a class value's synthesized constructor (`__class_ctor_<id>`) the receiver is the class's.
- **A local's level** (`array_locals`): `ARR_ALWAYS` with one definition, by an array literal, a `for..of`'s
  array, a read of an always-array field, a call of functions that always return one, or a copy of such a
  local, and no use that could come before the definition; `ARR_MAYBE` where every definition is an array,
  undefined or null (a local read before its definitions ran is undefined). A parameter has none.
- **`ARR_ALWAYS` needs the store first** (`FirstStores`): at every allocation of an instance that has the
  field, and in the class value's constructor, the field is stored in the sequence behind the allocation
  (the inlined initializers, or the constructor's own first stores, entered through direct calls with the
  instance for receiver) before any instruction names the instance otherwise. A parent's constructor that
  shows `this` before the child's initializers ran, a read before the store, a store under a condition
  leave the field at `ARR_MAYBE`.
- A field no read uses the level of is dropped: nothing to gain, and its stores stay unchecked.

**The accesses.** An `ARR_ALWAYS` local joins the known arrays (`ts_array_get_known` and the others: no
test). An `ARR_MAYBE` local's accesses are `ts_array_len_maybe` / `get_maybe` / `set_maybe` / `push_maybe`:
the object test, whose failing side does not return (it runs the tested access's own path, which throws
for undefined and null, and for any other value, which the proof excludes, a TypeError of its own).

**The stores the program does not show.** A computed key, `Object.assign`, `Reflect.set`, a store through a
type that hides the class: the class's descriptor carries the field's level (`ts_class_field.fact`) and the
runtime's store by key keeps it (`struct_field_set`): **a value that is no array (for `ARR_MAYBE`: nor
undefined or null) is a TypeError that names the field, where V8 stores it.** The deviation of the integer
slots, narrower: the field is declared an array, so the refused value contradicts the declaration, or is
an array behind a Proxy that a store the compiler cannot see puts there (a reactive wrapper assigned through
`Object.assign`). `TSAOT_ARRAY_FIELDS=0` compiles without the proof. The inline stores that would not check
are closed to such a field: the store by the class word asks `found == 1` (`class_field_lookup` adds the
level to `found`), and a site's cache is not filled for it. `delete` of a field abandons the instance's
layout, which a closed program has no route to.

tsc-ts: 511 candidates; 209 fields always arrays and 44 arrays or undefined before the unread are dropped;
282 functions always return an array. Statically 2,404 of 4,825 element reads, 2,600 of 5,105 lengths and
1,897 of 2,714 pushes are known. One thread (`build/up-af2` against `build/up-ls`, outputs identical):
instructions -1.0 to -1.9%, cycles -0.6 to -0.8% in quiet rounds (eleven; the compiler project, vue,
playwright). `TSAOT_ARRAY_FIELDS_LOG=1` prints the rounds and the fields (`!` always, `?` maybe);
`=name,...` also the first store that lowered a field of that name.

Tests: `tests/conformance/exhaustive/classes/array_fields.ts` (what V8 does too: fields stored first, late,
under a condition, by a method, read before their store, seen by a parent's constructor, losing their
proof to a parameter or a method's result), `tests/array_fields_gate.sh` (the refusals; the knob and a
program of open receivers as V8).

Not proved yet, by the profile's shares: the elements of an array of arrays (0.6: a table's `values[p][i]`;
the outer array would have to be the field's alone), a parameter (0.4: the generic entry's test and a wide
entry, as the numeric facts have), a constructor's parameter stored into a field (`NodeList.slots`,
`UnionType.types`, `Signature.parameters`: 0.3 together), a generic class with clones (`LinkTable.pages`:
the clones carry no tags), a closure's context (the module's constant arrays).

## Left

The first test of each receiver in each function stays. Removing it takes a fact about the value
before the function has tested it:

- **A parameter** (0.87% of the samples on such reads): every call that reaches the entry passes an
  instance. The numeric facts' machinery is the model (`docs/param_facts_design.md`: every call in
  the join, a wide entry for the calls the program does not resolve), with "an object" for the fact.
  Callers that tested the argument before the call are the common case since this session's change.
- **A value read from a field** (1.42%): every store into the field stores an instance, and no read
  comes before the first store. The second half is the hard one (a field assigned after its object
  is constructed, `parent!: Node`).
- **A call's result** (0.64%): the callee returns an instance on every path.
- **The class tests** (0.75%): their failing side is a legal program (another class's instance,
  structurally typed), so it returns.
- **The frozen test** (1.2 to 1.6% of the instructions): which classes an instance of can be frozen
  (`Object.freeze` on a value of the class's type, a graph published or an arena ended that can hold
  one). Not written.
