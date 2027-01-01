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
other side. (A constructor's parameter stored into a field, which the measurement above took for the key,
is 0.3.)

**The fact.** A field has a level: `ARR_MAYBE`, it holds an array, undefined or null; `ARR_ALWAYS`, it holds
an array whenever it can be read. A function whose every return is such a value has the level for its
result. `infer_array_facts` (emit_c.rs) finds them by rounds, as the integer slots are found
(`docs/int32_fields_design.md`): the candidates are assumed, a store or a return that does not bear a level
lowers its field or function, and a round that lowers nothing ends it (tsc-ts: eight rounds).

- **Candidates**: a field the program declares an array (the exporter's tags, `arrayValuedTag`: `array` for
  an array or tuple type, `array?` where undefined or null is among the declared values; where every
  instantiation agrees and no store is one the checker does not vouch for, as for the number tags), of a
  stable class that declares it, a plain slot in every class of its family (a specialization clone and its
  generic class run each other's methods through one layout; the family is the IR's `specializationOf`,
  version 3, and a generic class that has specializations keeps every field a value as they do, so the
  layout is one). Not a closure's context. An `array?` field stops at `ARR_MAYBE`: a store the compiler does
  not see may store the undefined its declaration allows (`Object.assign(this, options)`).
- **Only a field the root of its hierarchy declares.** A value typed with a class may be another class's
  instance from the same hierarchy (a downcast that is wrong for it, an override's narrower parameter, an
  array written through an alias typed with the parent: the next section; nothing tests a parameter's or a
  `this`'s class). What such an instance has at the offset of a field a subclass declares is its own
  business; the root's fields every instance of the hierarchy has, at the root's offsets, and every store
  into them through any class of the hierarchy is in the proof. (A value from outside the hierarchy makes
  the class unstable, and an unstable class has no candidates.) The subclasses' fields are a tenth of what
  there is to gain (`TSAOT_ARRAY_FIELDS_BELOW_ROOT=1`, a measurement: 250 fields against 198).
  **This holds for what is read, not for what a sibling makes the code write**: a store through an untested
  parameter of a field a subclass declares lands past a smaller sibling's end, in the cell behind it, and
  the cell behind it may be an instance whose root field is proven (the second review's
  `sibling_store_past_the_end.ts`: wrong values without array fields, a fault with them). Memory another
  object owns is written on main too; it closes with the class tests of the next section, and stays with the
  open cases until then.
- **Only in a program with closed receivers** (`docs/closed_receivers_design.md`): elsewhere every typed
  access keeps a side that reads by name, and no read could use a level.
- **A read carries a level only where it reads the field and nothing else** (`direct_only_class`): no guard,
  or a guard whose failing side does not return (the object test of a root's hint and of a parameter). A
  class test that falls to the access by name answers from whatever the receiver is, and proves nothing.
- **A store** lowers the field it writes to its source's level: through its class where the store has no
  other side; **by name**, every class's field of that name, where it may land on another object (a class
  test that can fail, a receiver of no class), except on a fresh object literal, which is no instance. In
  a class value's constructor that is no method of the class (the exporter's synthesized one, known by the
  `AllocClassValue` that names it) the receiver is the class's.
- **A local's level** (`array_locals`): `ARR_ALWAYS` with one definition, by an array literal, a `for..of`'s
  array, a read of an always-array field, a call of functions that always return one, or a copy of such a
  local, and no use that could come before the definition (a push counts); `ARR_MAYBE` where every
  definition is an array, undefined or null (a local read before its definitions ran is undefined). A
  parameter has none.
- **`ARR_ALWAYS` needs the store first** (`FirstStores`): at every allocation of an instance that has the
  field (the class, its clones, everything below them), and in the class value's constructor, the field is
  stored in the sequence behind the allocation (the inlined initializers, or the constructor's own first
  stores, entered through direct calls with the instance for receiver: a function's receiver is its
  parameter after the captured cells) before any instruction names the instance otherwise. A parent's
  constructor that shows `this` before the child's initializers ran, a read before the store, a store under
  a condition leave the field at `ARR_MAYBE`.
- A field no read uses the level of is dropped: nothing to gain, and its stores stay unchecked.

**The accesses.** An `ARR_ALWAYS` local joins the known arrays (`ts_array_get_known` and the others: no
test). An `ARR_MAYBE` local's accesses are `ts_array_len_maybe` / `get_maybe` / `set_maybe` / `push_maybe`:
the object test, whose failing side does not return (it runs the tested access's own path, which throws
for undefined and null, and for any other value, which the proof excludes, a TypeError of its own).

**The stores the program does not show.** A computed key, `Object.assign`, `Reflect.set`, a store through a
type that hides the class: the class's descriptor carries the field's level (`ts_class_field.fact`) and the
runtime's store by key keeps it (`struct_field_set`): **a value that is no array (for `ARR_MAYBE`: nor
undefined or null) is a TypeError that names the field, where V8 stores it.** The deviation of the integer
slots, narrower (Kaz allowed it): the field is declared an array, so the refused value contradicts the
declaration, or is an array behind a Proxy that a store the compiler cannot see puts there.
`TSAOT_ARRAY_FIELDS=0` compiles without the proof. The inline stores that would not check are closed to
such a field: the store by the class word asks `found == 1` (`class_field_lookup` adds the level to
`found`), and a site's cache is not filled for it. `delete` of a field abandons the instance's layout, which
a closed program has no route to.

tsc-ts: 389 candidates; 173 fields always arrays and 25 arrays or undefined; 278 functions always return an
array. One thread against the build before it (`build/gates_s373s/ab.log`, seven rounds, outputs identical):
instructions -1.65% (the compiler project), -0.73% (vue), -0.81% (zod), -0.81% (playwright), -0.88% (hono),
cycles within the noise (-0.4 to +0.3%). `TSAOT_ARRAY_FIELDS_LOG=1` prints the rounds and the fields (`!` always, `?` maybe);
`=name,...` also the first store that lowered a field of that name.

Tests: `classes/array_fields.ts` (what V8 does too: fields stored first, late, under a condition, by a
method, read before their store, seen by a parent's constructor, losing their proof to a parameter or a
method's result), `classes/array_fields_*.ts` (the first review's programs), `tests/array_fields_gate.sh`
(the refusals; the knob and a program of open receivers as V8), the runtime's test of the checked store, and
the proof-check build, which asserts every value an array fact hands over (7,440 places in tsc-ts, no
report over the five projects).

### The two reviews

Built first without the root rule (branch `attic/s373-array-fields`: -1.0 to -1.8%, every gate green), and
crashed three ways by a reviewer that had not written it:

1. a specialization clone's family was found by class name (a generic class named `Box$`, a generic `Box<T>`
   beside an unrelated `class Box`): the family is now the IR's;
2. the first parameter of a constructor with captures is its cell, not `this`: `this_param`, everywhere;
3. **the receiver was not what its type says**: an instance's field is an array, and the read was of
   something that is no instance. Undefined and null now throw (below); a value from outside the hierarchy
   makes the class unstable (three routes the exporter did not see, below); a sibling from inside the
   hierarchy is what the root rule is for.

The second review, of the form with the root rule, found four more programs that fault with the proof and
print a wrong value without it, all through the receiver again; the stores, the first stores, the returns
and the runtime's check held. Three were garnet's own faults, in programs that lie about nothing, and are
fixed (next section): a generic class and its specializations had two layouts; a class value typed with
another class's construct signature made the wrong class and was not seen by the flows; `C.prototype` is
typed `C` and is no instance. The fourth is the sibling's store above. Beside them it listed what differs
from V8 with and without the proof; fixed of those: an ES5 constructor whose `prototype` is a class's,
`new K<string>()` of a generic class's value. The rest are `tests/open_cases/`, among them an instance
replaced by scalars that keeps the fields of the loop's round before: resetting every field scalar where
the instance is made is right and cost `generic_kernel` six times its time (the scalar of a field the
constructor stores at once had two definitions and was no number any more), so it waits for a reset of
only the fields nothing stores first.

Not proved yet, by the profile's shares: the elements of an array of arrays (0.6: a table's `values[p][i]`;
the outer array would have to be the field's alone), a parameter (0.4: the generic entry's test and a wide
entry, as the numeric facts have), a constructor's parameter stored into a field (`NodeList.slots`,
`UnionType.types`, `Signature.parameters`: 0.3 together), a field a subclass declares, a generic class with
clones (`LinkTable.pages`: the clones carry no tags), a closure's context (the module's constant arrays).

## The ground under a class type (Session 373)

A typed access is an offset in the class's layout. What it assumes of its receiver:

| receiver | what tests it |
|---|---|
| a value read by a typed expression (a field's, an element's, a call's result): a **hint** | the hint's guard: the object test for a field the hierarchy's root declares, the class interval or the leaf's prototype below it; the failing side reads by name |
| a fresh allocation | nothing to test |
| a **parameter** typed with a class (`paramClasses`: the annotation) | that it is an object (Session 373 (15), below); its class, nothing |
| `this` of a method | nothing in the method; the call that the receiver's static type resolved tests that the receiver is an object, and not its class |

and what the exporter proves for it (`class_extract.ts`, pass 3, the structural flows): no value from outside
the class's hierarchy reaches the class's type, or the class is unstable and every access of it is by name.

**What the flows did not see** (each a wrong value or a fault on main, in a program TypeScript accepts
without a cast; fixed in Session 373, fixture `classes/structural_flow_function_types.ts`):

- a function type: `const mk: () => A = (): B => new B()` and `const take: (x: B) => R = (a: A) => ...` type
  a B as an A twice (`2 3 3` for V8's `2 1 1`). A flow into a function type is now a flow through its
  signatures (a result forward; a parameter backward, as a claim: `flowSignature`), a function-typed property
  and a method of a type the program declares likewise.
- an array written through an alias: `const gs: G[] = hs; gs.push(new G())` puts a G among the `H[]`'s
  elements. The elements' types flow both ways for a mutable array.
- `Object.assign({}, c)`: TypeScript reduces `{} & C` to `C`, and the value is a plain object (`copy.n` read
  12884901888 for 5; a parameter's access faulted). A class among the result's types is unstable when the
  target is no instance.
- a construct signature (Session 373 (16)): `const K: new () => A = B` makes a B that is typed an A, and
  `new K()` made an A, the expression's type, where the binding names B. A flow into a constructor's type is
  a flow through its construct signatures, and `new` of a binding that names a class makes that class.
- the prototype object: `C.prototype` is typed `C` and has none of its fields (`const p: C = C.prototype`,
  `Old.prototype = C.prototype; new Old()`). Used as a value (not as the object of a member's access) it
  makes the class unstable and the program one of open receivers, and the runtime raises its flag where a
  function's `prototype` is assigned an object behind a class with fields (a sixth point,
  `fn_prototype_assigned`).
- a generic class and its specializations: the class's own instantiations (as an ancestor, or past the cap
  of specializations) gave it unboxed fields the specializations do not have, and a parameter typed
  `Pair<string>` read a specialization's instance through the generic class's layout (`3 0` for `3 3`, a
  double for a boxed number). A generic class that has specializations keeps every field a value.

No class of tsc-ts, hono, zod, rxjs or vue changes its verdict by them (one error class of yaml does).

**Undefined and null** (Session 373 (15), `nullish_receivers`, fixture `classes/nullish_typed_receivers.ts`).
A class-typed value is undefined in programs that lie about nothing: `xs[5]` has the element's type under
TypeScript's default options, and so have a hole, `m.get(k)!` and `a.next!`. `xs[5].show()` and `f(xs[5])`
with `f(p: A)` reading `p.items` were faults, where V8 throws a TypeError a `try` catches. Two tests, each
with a failing side that does not return and V8's message:

- a parameter's access tests that the parameter is an object (`HintGuard::Object`; the struct is still read
  as the annotation's class);
- a call the receiver's class resolved (a method, a getter, a setter) tests its receiver before the call, as
  V8 reads the member of the receiver before it calls it (`ts_method_of_no_object`: "Cannot read properties
  of undefined (reading 'show')"). An object the function made and the method's own `this` need none.

tsc-ts: +1.6 to +3.1% instructions, about +1% cycles (the parameters' tests are four fifths of it: +2.4%
against the calls' +0.6% on the compiler project); the 102 bench kernels stay in their budgets.
`TSAOT_NULLISH_RECEIVERS=0` compiles without the tests, `=params` and `=calls` with one kind. What gives it
back is a fact, not another test: a parameter every call of which passes an object (the callers' own `this`,
their tested parameters, what they made) needs none, which is the first half of the parameter class facts
below; or a fault at the access turned into the TypeError by the fault handler (no instruction, a handler
for four platforms, and no member's name in the message).

Nobody has this for nothing. scriptc (probed with `--emit llvm`, Session 373) throws V8's TypeError at the
use, for a parameter too, by an explicit test before every property read and before a resolved call
(`icmp eq ptr %p, null`, a branch to the thrower), and leaves the repeats to LLVM; its class-typed value is
a pointer and undefined the null pointer, so a test is one instruction (`cbz`) where garnet's tagged word
takes two. V8 and JavaScriptCore (Bun) trust no type: every property access checks the object's shape (V8's
undefined is a heap object with a map of its own, so the same check answers; JavaScriptCore tests "a cell"
first), and their optimizing tiers remove the repeats inside a function and leave the function when one
fails. What garnet had before was no test at all.

**A sibling behind a class type is read by name since Session 382** ("A sibling behind the type" below; the programs are
`tests/conformance/exhaustive/classes/sibling_*.ts`). What was open until then: a value from inside the hierarchy. A sibling's
instance stands behind the class's type through a downcast that is wrong for a value, an override's narrower
parameter, an array's alias typed with the parent. A hint's guard answers for it by name. A parameter's
access and a resolved call do not: they read the class's layout out of the sibling (a wrong value where the
layouts differ, the right one by luck where they agree; a fault if what is read there is no value), and a
store through them of a field the class declares below the root writes past a smaller sibling's end. And
more routes from outside the hierarchy that the flows do not follow yet: an overload that answers a class
over an implementation of a union, `"f" in x` and a type guard's other branch, a cast to a type parameter
(`JSON.parse(text) as T`), a `this:` parameter given by a `thisArg`. Kaz
(2026-12-13): finding these is the soundness checker's work, a project of its own; garnet goes on with its
optimizations.

`TSAOT_PARAM_CLASS_HINTS=1` measured the plain remedy for parameters (`local_class_map` leaves the
annotations out, so each access takes its own hint): three of the four sibling programs and the undefined one
then printed what V8 prints; tsc-ts runs +2.8% (the compiler project), +2.0% (vue), +1.6% (hono) more
instructions, +0.7 to +1.0% cycles. More than array fields give back. So the remedy to build is the proof,
with the test where the proof fails:

1. **A parameter's class is a fact when every call that reaches the entry passes an instance**: an
   allocation, a value a class test dominates, a parameter or a `this` with the fact, a field or an array
   whose stores are all such values (the rounds of the numeric facts, `docs/param_facts_design.md`: typed
   call sites in the join, a function a value can reach has none).
2. **Where it is no fact, one test at the entry** (the class interval; the function's wide entry reads the
   parameter by name), in place of a test at every access.
3. **A resolved call tests its receiver the same way** where the receiver is a hint and the method's class
   is below the root (`method_on_sibling.ts`), or the method's `this` is no fact.
4. The object test for a parameter that may be undefined, by a failing side that does not return.

### A sibling behind the type (Session 382)

The plain remedy is the default now, and the resolved call has the test of point 3; `TSAOT_PARAM_CLASS_HINTS=0` takes the annotations'
word again. (It costs 0.7% of tsc-ts's instructions, and the marks on the siblings' fields 0.3%. The same switch cost +1.6 to +2.8% in Session 373:
the parameters' class facts of Session 374 and the merging of the guards came in between.)

- **A parameter's class is a hint.** Each access tests the object's class word as an access through any other local does, and one that is no
  instance is read, stored and called by name.
- **A call that the receiver's static type resolves** (`Inst::Call.receiver`, set by `devirt.rs`) tests that the receiver's class
  index lies in the class's interval (`outside_call`), except for `this`, an object made in the function, a class without a parent
  that nothing else can stand behind, and a private name. Another object's method is found by its name and called as an untyped call is
  (`ts_outside_call`).
- **What a sibling answers is not what the method's facts say.** The caller took the result for an integer, a number or an object
  because the method returns one. `ts_outside_result` holds a sibling's answer to that (`return_fact_level`) and throws a TypeError
  that names the member where it is something else (V8 goes on with the value): `tests/lying_types/sibling_results.ts`.
- **A sibling's field is not what the class's field is.** A number field read through the class's type may be missing, a fraction,
  a getter's answer or a string in the object that is there. `sibling_fields` asks for every class type that another class's object
  can stand behind what the fields of that name are in those classes: where one has none, the value read can be undefined and is
  marked so (`docs/absent_numbers_design.md`); where one holds a fraction, the read is no integer. What is left is a value of another
  kind: `ts_get_outside_number` and `ts_get_outside_integer` throw a TypeError that names the field.
  `TSAOT_SIBLING_FIELDS=0` leaves the marks out (a measurement: the sibling's missing number is then NaN).
- **A getter or a setter behind a class type** that a literal or another class can stand behind is the object's own property then
  (`ts_outside_get`, `ts_outside_set`): it was "value is not a function".
- **A private element** is trusted only behind a class that no sibling can stand for (`privateReceiverProven`): a sibling has no
  such element, which is a TypeError.

## Checking what the compiler trusts: the proof-check build (Session 373)

`TSAOT_PROOF_CHECK=1` (the analyzer's and the program's environment) is a build for the test suites in which
the generated code asserts what it otherwise uses without a test. The first fact it asserts is the one the
section above is about: where a function is entered, **a parameter typed with a class, and a method's `this`,
hold an instance of the class, or undefined or null** (`emit_proof_checks`, `ts_proof_check_class`: the class
word in the class's interval). Asserted only where an access of the parameter would have no test: a stable
class with struct fields, in a program of closed receivers (an open program keeps the flag's test at every
typed access), and not for a generic class whose specializations stand in for it with another layout. A
specialization's instance in its generic class's method, and a subclass's of one, have the class's layout
and pass (found by the exporter's name for a specialization, `<class>$<type arguments>`, as `set_class_dfs`
finds it: the relation should be in the IR). A violation prints the function, the parameter and the two
classes and aborts; `TSAOT_PROOF_CHECK=report` in the program's environment prints each place once and goes on.

```
garnet: proof check: fn_0_head, parameter 0 is typed A and holds an instance of B
```

What it found on its first day:

- the four sibling programs (`classes/sibling_*.ts`), each at the function where the wrong
  value enters (`tests/proof_check_gate.sh` holds it to that);
- **the `this` of a function with captures**: a class in a function has methods whose first parameters are
  the captured cells, and nine places took the first parameter for `this` (`Counter_ctor, parameter 0 is
  typed Counter and holds an instance of __ctx_makeCounter`): the cell had the class for its type, and `this`
  none. A wrong read needed a field named like the cell's (the review's `f1c` case); fixed (`this_param`:
  the parameter after `capture_count`). tsc-ts has no such method, its C is the same;
- nothing else: conformance under the check is 915/915 in the strict profile and 915/915 in the default
  one, and tsc-ts built with it reports nothing over the five projects. So what the open cases show is not
  something the suites or the compiler's own source do: it has to be sought by programs made for it.

The second fact it asserts is an array fact's (`ts_proof_check_array`): what a field's read or a call hands
over under one is an array, or for the lower level an array, undefined or null.

How it is used: a change that takes a test away from a typed access runs
`TSAOT_PROOF_CHECK=1 TSAOT_CONF_STRICT=1 scripts/gate.sh conf all` beside the ordinary gates, and a fact a
new proof adds gets its assertion here first (next: a value the code takes for an array without the test, an
integer slot's load, a field's unguarded read through a hint the proof removed). It asserts on the paths a
run takes; the proofs' own check is the certificate and its checker (the memory-safety plan of 2026-10-31),
for which this is the dynamic half and the oracle of generated programs.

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
