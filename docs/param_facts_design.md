# Parameter facts: every call that enters, and a wide entry for the others

Session 372. Analyzer (`emit_c.rs`), runtime (`ts_rt.h`). Follows `docs/direct_entry_design.md` (the direct
entries) and `docs/int32_fields_design.md` (the numeric facts).

## What was wrong

A `number` parameter is compiled as an integer (`long long _pN`) when the numeric analysis proves every
argument an integer; the fact is the join of the arguments (`infer_program_param_facts`), with their sign,
range and constant. The join was taken over the calls the program resolves (one function, a set), and the
function's generic entry, which every other call enters, converted its argument by a C cast:

```ts
interface Shape { area(scale: number): number }
class Sq implements Shape { area(scale: number) { return (scale | 0) + scale; } }
const q = new Sq();
q.area(3);                       // the one resolved call: `scale` is an integer
const s: Shape = q;
s.area(1.5);                     // 2 (V8: 2.5): the generic entry cut the fraction
[1.5].map((v) => q.area(v));     // fine: resolved
[3.5].map(work);                 // `work` called directly with integers elsewhere: cut
```

Silent, on `main` since the facts exist, for a call by name on a receiver of an interface, a union or `any`,
a method read as a value (`const f = a.m`, `const { m } = a`), a setter stored through `any`, a function
handed to a builtin (`map`, `reduce`, `sort`, `then`, `Reflect.apply`, `call`, `apply`), stored into an element
or a `Map`, yielded or awaited, and a call by a computed key. The fixture is
`tests/conformance/exhaustive/functions/param_facts_unseen_calls.ts`.

## The rule

**A typed call site's arguments are in the join; every other entry tests its arguments.**

1. The calls with typed arguments are the resolved ones (`CalleeRef::Direct`, `Set`) and the calls by name
   (`CalleeRef::Method`), which enter a method through the table of the receiver's class or a known callee
   with arguments in the callee's representation. A call by name contributes its arguments to **every class
   method of the name** (`methods_by_name`): the table's candidates, the known callees and whatever the
   prototype lookup finds are among them. A call with a spread contributes no fact.
2. A function a value call can enter has no fact (`infer_indirect_funcs`): a function value that leaves the
   instructions which only pass it on (every operand that is not a copy, a global, a comparison, `typeof` or a
   property read of the function itself), a class's constructor and accessors, the methods the runtime calls
   by itself (`toString`, `valueOf`, `toJSON`, `next`, `return`, `throw`, `then`, a symbol's), a method read
   as a value (`LoadMethodValue`, or a `LoadField` of its name through a receiver without such a field), and a
   function without a direct entry (its one entry is everybody's). These are for speed: such a function
   would test its arguments at every call. A function value's sets are kept between the rounds of the scan,
   so a local read in a loop before the copy that fills it has its functions.
3. What is left is a function with facts whose generic entry something still reaches: a method through a
   computed key or a reflection, which no analysis of the instructions sees. Its generic entry tests each
   argument against the parameter's fact (`ts_param_i64_fits`: a number, an integer, within the bounds, not
   -0), goes on to the direct entry when all fit, and enters the function's **wide entry** otherwise.

## The wide entry

`fn_<id>_<name>__wide_d` and its generic entry `fn_<id>_<name>__wide`: the same function emitted again
(`wide_clone`, `wide_entry_sigs`) with no fact of its parameters. In it:

- a resolved call of a function that has a wide entry calls that one, so its arguments are held to nothing
  (the set of functions with a wide entry is closed under the resolved calls of their bodies);
- a call by name is the lookup alone (no method table, no known callee), whose callee's generic entry tests;
- there is no numeric (`_i64`, `_f64`) entry, whose facts are their call sites';
- an integer return proven for a function with a wide entry is not assumed (`INT_RETURNS`: proven under the
  facts);
- the body is a copy of the instructions, so what the analyses keep by an instruction's address (a store
  proven an integer's, an elided check) is the original's and the copy takes the general path;
- a store into an integer field takes the field's rule (`ts_int_field_value_k`: an integer, or the TypeError
  that names the field), as a dynamic store does.

So an argument that is no such integer runs the function with the semantics of a build without facts. A
function has a wide entry when it has a fact and a generic entry, or a wide body calls it:
`TSAOT_PARAM_FACTS_LOG=1` prints the count, `TSAOT_WIDE_ENTRIES=0` leaves them out (the parameter test is then
`ts_param_i64`, a TypeError that names the function).

A fact of a value that is no integer is dropped at the end of the join: a generic entry can test an integer.

## Cost

tsc-ts on upstream's sources (five projects, one thread, plain builds): 638 functions have a wide entry, the
binary is 2.9% larger, the instructions +0.2 to +0.3% against the facts as they were (926 direct entries
with an integer parameter where 1,093 had one; the 167 lost were not integers at every call). The wide
bodies do not run in a program whose computed calls pass what the written ones do.

## Left

- (Done in the next commit: a parameter of an exported function has facts. `is_exported` seeded
  `infer_indirect_funcs` from before the whole-program build; with the rule above nothing needs it.
  `TSAOT_EXPORTS_INDIRECT=1` restores it for a measurement.)
- A constructor has no fact. A call by name could count the receiver's class (the table's candidates only)
  where the receiver is a stable class, as a resolved call does.
- The join starts from nothing known and runs eight rounds: a parameter passed along a recursion, or along
  more than eight calls, stays unknown.

## The number facts inside a function

`infer_numeric_analysis` concludes from a function's own instructions which locals are integers, their sign and their
range. Three rules it has to keep, each broken once (the first two silently, from the first commit to 2027-01-01):

- **A parameter, and what a `catch` binds, has a value no instruction gives** (`defined_outside`). Without a fact from
  its calls it starts as unknown. `if (x < 0) x = 0; return x + 1` was an integer's sum, and f(0.75) was 1.
- **What a loop's condition says holds up to the first write of either side** (`collect_loop_nonneg_subs`): `n - i` is
  not negative in a loop that runs while `i < n`, until the body moves `i` or `n`. A loop or a `try` that writes one
  anywhere says nothing inside.
- **A condition's knowledge is applied to a range as well as to a value without one.** `n - i` of two known ranges was
  [-n, n], the sign was lost, and `int_kernel` did its remainders on doubles.

A remainder by a constant c then asks for the largest value of its left side (`int_upper_bounds`: over the definitions,
through copies, sums, products, differences and remainders; the ranges of the facts are 4096 wide at most, so that a
loop's fixed point ends). Below c the remainder is the value; below 2c it is one subtraction; from 4c on, within 32
bits, it is a division of 32 bits; else the test for 2c stands before a division of 64. `sum = (sum + a * b) % m` is the
usual second case, and there the division was on the loop's one chain of dependent instructions.

Cycles on the development machine: `int_kernel` 983 M to 345 M, `obj_kernel` 327 M to 218 M,
`s = (s * 31 + 17) % 1000007` 1,743 M to 977 M for 50 million rounds.

`scripts/fuzz/run.sh writes` makes programs of this kind: parameters written on some paths, loops that move their
counter before they use it, values a `catch` binds, remainders of bounded sums.
