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

### The facts, measured (`TSAOT_ARRAY_FACTS=measure`)

`infer_array_facts` (emit_c.rs) is those rounds: every field of a stable class, every parameter of a
function that only resolved calls enter, every return and every global is assumed to hold an array,
undefined or null; a store, a call's argument, a return or a global's assignment of a value that is none
under what is still assumed refutes its target; a round that refutes nothing ends it (tsc-ts: fourteen
rounds, three seconds). A local is one when every definition of it is (`array_fact_locals`: a literal,
undefined, null, a `for..of`'s array, a rest, a copy, a load of a field or a global with the fact, a call of
functions that return one, a builtin that makes an array). The accesses of such a local are
`ts_array_len_maybe` and the others: the object test, a failing side that does not return, the known access.

**It is a measurement, not a mode**: nothing tests the arguments of a call the program does not resolve,
and nothing checks a store by a computed key or through `any`. `TSAOT_ARRAY_FACTS_LOG=1` prints the rounds
and the fields left, `TSAOT_ARRAY_FACTS_WHY=name,...` the first store, argument or return that refuted a
field, a parameter or a function of that name.

tsc-ts: of 6,171 fields 354 are left, of 17,768 parameters 333, of 13,555 returns 3,310, and no global
(module constants are fields of the module's context, and have the fact: `noStatements`, `noDeclarations`).
One thread: instructions -0.7 to -0.8%, cycles about -1%. The fields that carry the weight are not among the
354: `NodeList.slots`, `UnionType.types`, `Signature.parameters`, `Symbol.declarations` are each refuted by
their constructor's parameter, and **every constructor is a function a value can reach** (`infer_indirect_funcs`:
the class is a value), so no constructor's parameter is a candidate. That is the next thing to build:

1. **Constructors' parameters**: a class whose value never reaches a construction the program does not
   resolve (a `new` of a value, `Reflect.construct`, a base class that is an expression) is entered by its
   `new C(...)` and `super(...)` sites only, and their arguments are in the rounds.
2. **Entries**: a function with a fact and a generic entry tests the fact there and takes the wide entry
   (the numeric facts' rule), or has no fact.
3. **Dynamic stores**: a slot kind for a field with the fact, which a store by key checks as it checks an
   integer slot (a TypeError naming the field, where V8 stores the value: the integer slots' deviation, with
   their knob).
4. The failing side's own errors (the read of `length` of undefined, an element of null), the fixtures of
   lies (a Proxy, a typed array, a string behind an array type stored in a field: each refutes or is
   checked), the gates.

## Array fields: built, measured, not landed (Session 373)

Where the tested accesses' arrays come from, by a profile (`scripts/prof_array_origins.py`, the compiler
project, a build with line tables): the tested accesses are 3.8% of the samples; 2.2 read their array from a
field by a load that has no test at all (`this.pages` in a table's method, the checker's working lists), 0.6
from an element of another array, 0.4 from a parameter, 0.2 from a call's result, 0.1 from a field under a
class test that can fail. A constructor's parameter stored into a field, which the measurement above took for
the key, is 0.3.

So the proof was built for fields (branch `attic/s373-array-fields`, with its docs, its fixture and its gate):
two levels for a field the program declares an array, in a stable class of a program with closed receivers:
an array, undefined or null (the read keeps the object test), and an array whenever the field can be read (no
test), which needs the field stored first wherever an instance is made. Found by rounds over the stores and
the returns; the stores the program does not show are checked by the runtime (a TypeError that names the
field where V8 stores the value: the one deviation, which Kaz allowed). tsc-ts: 209 fields always arrays, 44
arrays or undefined; one thread's instructions -1.0 to -1.8%, cycles -0.6 to -0.8%; every gate green.

A reviewer that had not written it then crashed it three ways (`tests/attic_array_fields/` on that branch):

1. a specialization clone's family was found by class name (a generic class named `Box$`, a generic `Box<T>`
   beside an unrelated `class Box`);
2. the first parameter of a constructor with captures is its record, not `this`;
3. **the receiver was not what its type says**: the field of an instance is an array, and the read was of
   something that is no instance.

The first two are faults of the change. The third is the ground the change stood on, and it was not sound
before the change either: the next section. Array fields come back after it, with the two faults fixed; a
form that does not wait for it keeps the proof to fields declared by the root of their hierarchy (every
instance a sibling confusion can put behind the type has the field at the offset, and its stores are in the
proof), which keeps the tables and the checker's lists.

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

**What is still open** (`tests/open_cases/typed_receivers/`): a value from inside the hierarchy. A sibling's
instance stands behind the class's type through a downcast that is wrong for a value, an override's narrower
parameter, an array's alias typed with the parent. A hint's guard answers for it by name. A parameter's
access and a resolved call do not: they read the class's layout out of the sibling (a wrong value where the
layouts differ, the right one by luck where they agree; a fault if what is read there is no value). Kaz
(2026-12-13): finding these is the soundness checker's work, a project of its own; garnet goes on with its
optimizations.

`TSAOT_PARAM_CLASS_HINTS=1` measures the plain remedy for parameters (`local_class_map` leaves the
annotations out, so each access takes its own hint): three of the four sibling programs and the undefined one
then print what V8 prints; tsc-ts runs +2.8% (the compiler project), +2.0% (vue), +1.6% (hono) more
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

- the four sibling programs of `tests/open_cases/typed_receivers/`, each at the function where the wrong
  value enters (`tests/proof_check_gate.sh` holds it to that);
- **the `this` of a function with captures**: a class in a function has methods whose first parameters are
  the captured cells, and nine places took the first parameter for `this` (`Counter_ctor, parameter 0 is
  typed Counter and holds an instance of __ctx_makeCounter`): the cell had the class for its type, and `this`
  none. A wrong read needed a field named like the cell's (the review's `f1c` case); fixed (`this_param`:
  the parameter after `capture_count`). tsc-ts has no such method, its C is the same;
- nothing else: conformance under the check is 915/915 in the strict profile and 915/915 in the default
  one, and tsc-ts built with it reports nothing over the five projects. So what the open cases show is not
  something the suites or the compiler's own source do: it has to be sought by programs made for it.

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
