# An entry without a frame

Session 373. The first item of "Next" in `docs/c_for_the_compiler_design.md`, built: a function
that answers from a field or a flag before its first call is emitted as two C functions, so that
the answer costs no frame. The design note of Session 367 (`docs/TODO.md`, "an entry without a
frame, by running the pure start of a function again") is what this follows, with the text of the
entry made by the emitter itself instead of by macros.

## The setting

The C compiler sets a function's frame up at its first instruction whenever a value lives across
a call anywhere in the function. The parameters do, so they are copied into callee-saved
registers in the entry block, and the place where those registers are saved must come before
their first use: LLVM's shrink wrapping then has nowhere to move the frame to. Measured on tsc-ts
(the TypeScript compiler project, one thread, `scripts/prof_pc.py` and a census of the sampled
functions' first instructions):

- of 703 generated functions with samples, 667 set their frame up within their first two
  instructions, 17 after a test, 19 have none;
- 15.6% of all samples are on the saves and restores of callee-saved registers, 1.3% on the stack
  pointer's adjustment, 1.0% on `ret`;
- a function that returns early most of the time pays all of it: four to seven register pairs
  saved and restored for a load and a compare.

A profile tells the C compiler which paths are cold and it splits the live ranges around them;
a plain build has no such knowledge, and the static estimate takes an `if` for an even bet.

## The form

For a function `F` with a direct entry (`fn_N_name_d`), the emitter writes

```c
static TS_AOT_REST tsv fn_N_name_d__full(tsv _p0, tsv _p1){   /* the function as it was */
  ...
}
static tsv fn_N_name_d(tsv _p0, tsv _p1){                     /* its entry */
  tsv v0 = TS_UNDEFINED; ...                                  /* the locals the entry names */
  v0 = _p0; v1 = _p1;
  v3 = (((Class7*)ts_obj_ptr(v1))->f12);
  d5 = (v3 != TS_UNDEFINED);
  if ((d5 != 0)) {
  return v3;                                                  /* answered: no frame was needed */
  } else {
  }
  return fn_N_name_d__full(_p0, _p1);                         /* anything else: the function in full */
  return TS_UNDEFINED;
}
```

- **The entry** is the leading part of the body that changes nothing: constants, copies,
  arithmetic and comparisons of unboxed values, struct reads of fields, global reads, `if`s and
  returns, each written by the emitter's ordinary code for the instruction (`emit_entry_seq`). The
  first instruction on a path that is none of these is replaced by the **leave**,
  `return F__full(the parameters)`: a call in tail position, with the arguments in the registers
  they arrived in. The failing side of a struct read's guard (a receiver that is no instance of
  the class, `undefined`) leaves too, where the full body calls the generic read
  (`ctx.entry_leave` in the `LoadField` arm).
- **The function in full** is the body unchanged under the name `F__full`, declared
  `TS_AOT_REST` (`noinline`): inlined back into the entry it would bring its frame with it. Every
  caller calls the entry, which is small: the C compiler inlines it into most of them, so the
  answer from a field is in line at the call site and the function in full is called only for
  what needs it.
- A path that leaves has changed nothing, so the function in full starts again from the arguments
  (`_pN`, which generated code never assigns) and computes what the function always computed. A
  parameter's local assigned in the entry (`k = k | 0`) is the entry's own.

## What is pure

The rule is on the text, not on the instruction's kind. An instruction of a candidate kind
(`Const`, `Copy`, `BinOp`, `UnOp`, `LoadField`, `LoadGlobal`, `Return`) is emitted into a
scratch string and kept only if every identifier written as a call in it is in
`ENTRY_PURE_CALLS`: the header's helpers that make no call on any path and write nothing
(`ts_is_obj`, `ts_obj_ptr`, `ts_to_num`, `ts_to_int32`, `ts_truthy_fast`, the `typeof` tests that
read a tag, `ts_eq_num`, ...), and the leave itself. A text with a static cell (an inline
cache), a frame slot, a label or a write through a struct pointer is refused whatever it calls.
So a `+` of two strings (`ts_add`), a field read through an inline cache, a `===` that compares
strings, an accessor (a call), a read of a `let` in its dead zone: each ends the entry at that
instruction, and what the emitter may write for a kind in the future is judged the same way. A
helper added to the list must be read first: one call on a cold path of it (a Proxy test's
out-of-line half) gives every entry that uses it a frame, and one store makes the leave wrong.

Everything else leaves: calls, stores, allocations, loops, `try`, element reads.

## Which functions

A function gets an entry when (`emit_function`):

- it has a direct entry with static storage and no leaf attribute, is no coroutine, has no rest
  parameter, no root frame and no roots to pop, no check of `this`, and is not a recursion
  without an exit (`TS_NO_TAIL_CALLS`: its calls must stay calls, `docs/exceptions_design.md`);
- its body calls or allocates (what gives it a frame);
- the entry reaches a `return` through pure instructions, at least one path leaves, and the
  entry holds at most `TSAOT_ENTRY_SPLIT_MAX` instructions;
- the function holds at least `TSAOT_ENTRY_SPLIT_MIN` instructions: a smaller one the C compiler
  inlined whole into its callers, and the function in full, never inlined, ends that.

A head line the entry does not know (a stack cell's declaration, a JSON scope) means no entry.

## Units

The splitter reads the two functions as it reads any (`c_units.rs`): `TS_AOT_REST` is a macro
without parentheses, so the name is still the identifier before the first parenthesis. The entry
is small and gets a `static inline` copy `F_d__i` in every unit that calls it, as any small
function does; the copy's call of `F_d__full` makes that function external.

## Measured

tsc-ts on upstream's base (`build/up-base` against the same sources with the entry), one thread,
five alternating rounds, instructions (median) and cycles (minimum):

| project | functions' work | instructions | cycles |
|---|---|---|---|
| the TypeScript compiler | 9.109 -> 9.019 G | -0.99% | -1.06% |
| vue | 16.477 -> 16.369 G | -0.66% | -0.88% |
| zod | 22.960 -> 22.823 G | -0.60% | -0.55% |
| playwright | 14.808 -> 14.730 G | -0.53% | -0.88% |
| hono | 3.353 -> 3.339 G | -0.41% | -0.22% |

1,589 of tsc-ts's 13,672 functions have an entry (at most 50 instructions in the entry, at least 25
in the function); the generated C grows by 2.3%, the binary by 0.4%, the analyzer's run by nothing
that shows. The reports are those of the build without (the five projects in four modes, the counts
of types and symbols, TypeScript's 12,444 test cases).

Where it comes from, from the profile of the compiler project: the samples on frame instructions
(saves, restores, the stack pointer, `ret`) fall from 17.9% to 16.1% of all.

## Tried and not kept

Each was built and measured against the form above (same sources, five rounds); the form above
won every time, and the code of these is gone.

- **A callee's leading part in the caller's entry** (a "try" variant of every function: its
  entry-mode body, always inlined, that answers or reports through a flag that it would leave;
  the leading parts made callee first in a pass before the functions). The commonest reason a
  function has no entry is that it calls another generated function before its first return
  (4,845 functions; by frame samples 3.2% of all samples). With the variants 1,825 functions had
  an entry instead of 1,455 and the run was slower than without: compiler -0.40% instructions
  where the plain form has -0.70%, cycles -0.23% against -0.67%.
- **A loop's first round** (a `switch` is a loop its arms break out of; `do { ... } while (0)`
  with the leave at the back edge): -0.17% on the compiler project against -0.66%.
- **Element and length reads** (`ts_array_get_pure` and friends: the value where the read is a
  load, the leave where it would call): +0.48% on the compiler project.
- **A smaller entry**: at most 12 instructions +0.44%, at most 20 -0.17%, 30 -0.62%, 50 -0.47%
  (the compiler project, every function eligible). The small entries alone are a loss: they are
  the entries of small functions, which the C compiler inlined whole. Hence the floor on the
  function's size, measured with an entry of at most 50: no floor -0.61 / -0.87 / -0.35 / -0.09%
  (compiler, vue, zod, playwright), 25 instructions -1.00 / -0.66 / -0.64 / -0.55%, 40
  -0.91 / -0.71 / -0.58 / -0.45%, 60 -0.46 / -0.31 / -0.33 / -0.18%, 80 and 160 nothing.

The reading: an entry pays where the function is large enough not to be inlined and its leading
part is a few field tests that usually answer. Longer leading parts are run twice when they
leave, and what they add to the entry is added to every caller the entry is inlined into.

## Knobs

`TSAOT_ENTRY_SPLIT=0` keeps every function whole; `TSAOT_ENTRY_SPLIT_MAX` (the entry's
instructions), `TSAOT_ENTRY_SPLIT_MIN` (the function's); `TSAOT_ENTRY_SPLIT_LOG=1` prints, for
each function with calls, the entry it got or the reason for none, and the instruction every
entry leaves at. The parity oracle builds without direct entries (`TSAOT_DIRECT_ENTRY=0`), so no
function has an entry there.
