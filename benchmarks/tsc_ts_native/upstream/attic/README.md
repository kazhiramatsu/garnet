# Not applied: the flow memo (Session 373)

`flow-memo.patch` is a change to tsc-ts (against `8c3ea91` with `../patches/0001` to `0009`) that is **not
exact** and is not applied: `scripts/build_tsc_ts_native.sh` takes `../patches/*.patch` only. It is kept
because the measurement, the method and what a review found are what the next attempt starts from.

## What it is

A walk of the flow analysis (`getFlowTypeOfReference`) goes back from a reference frame by frame
(`getTypeAtFlowNode`), and a function that names a variable twenty times walks most of the same way twenty
times. In the compiler project the walks are 17% of a check on one thread, half of all frames start at a
node where an earlier walk of the same reference started one (`docs/TODO.md`, Session 373 (7)), and
upstream's one kept walk a reference (`FlowWalk`) answers 290 of a million frames. The patch keeps each
frame's result by its start node and the reference (an identifier), 1,024 entries a checker, and a later
frame that comes to the node ends there; a frame is kept only if walking it again makes nothing (no type,
signature, symbol, instantiation, report, circularity, no read of a passing state). tsrs has such a memo
(`notes/flow-memo.md` in its sources), and its seven conditions are the patch's.

One thread, instructions / cycles, plain builds under garnet: the compiler project -4.8% / -3.0%, vue -1.4%
/ -1.2%, playwright -1.0% / -0.8%, hono -0.5% / -0.2%, zod -0.5% / -0.2%.

## Why it is not applied

It passed everything there was: the five projects' reports four ways and their counts of types, symbols and
instantiations, TypeScript's 12,444 test cases on one thread and with two checkers, the threads' cases, and
its own verification (`TSC_TS_FLOW_MEMO=verify`: every answered frame walked again and compared; 331,000
frames in the five projects, and the test cases). A reviewer that had not written it then wrote six programs
of twenty lines in which the compiler reports something else with the memo, and three larger projects
(next.js, effect, vscode: 1.2 M answered frames) in which it does not. `flow-memo-cases/`:

| case | without the memo | with it |
|---|---|---|
| `t01b` (try / finally) | TS2345 | no diagnostic, exit 0 |
| `t03` (the same, the other way) | no diagnostic | TS2367 |
| `t14` (the same, the clean walk second) | `Argument of type 'number'` | `'string \| number'` |
| `t05` (loop, finally, a closure) | `'string \| number \| true'` | `'number \| true'` |
| `t02`, `t04`, `t08` | | one type and symbol more, or less |
| `gen09.py t09 9000 60 full` | exit 0 | TS2589 |

`compare.sh <binary of the patched build> [case...]` runs each with the memo and with `TSC_TS_FLOW_MEMO=0`.

The argument of the patch covers what a kept frame reads and makes. A frame that is walked also **leaves**
things that later code takes, and a frame that is answered leaves none of them:

- **A type in `flowTypeCache`** (`getTypeOfExpression` stores what it computes while a walk is in
  progress). A later `getTypeOfExpression` of the same node, in another state (under a reduce label: the
  `finally` of `t01b`), takes the cached type where the frame was walked and computes its own where it was
  answered. The types differ: this is TypeScript's own dependence on the order of its walks, and a memo has
  to reproduce it.
- **The walk's shared flow nodes.** A frame caches the last shared node of its way; a later frame of the
  same walk, in a loop's analysis or under a reduce label, takes it. Answered, the first frame caches none
  and the later one walks, in its state.
- **The instantiation count's reset** (`checkExpressionEx`): the count before and after an answered frame
  add up in one window (`t09`).
- **Upstream's kept walk** (`FlowWalk`): a frame that ended on it was kept, and the kept walk is replaced
  later; and a walk the memo shortens is not kept by upstream where the walked one is.
- **The walk made again at the depth limit** repeats what the abandoned one made.
- Its own verification walks the frame it checks, and so leaves what the answered frame did not: it reports
  none of these. Only the comparison with the memo off does, on a program that has the shape.
- `FlowNode.flags` carries the node's hash number in its high bits; `drivers/bind.ts` prints the flags whole.

Answering only where the answer ends the whole walk (the first frame: nothing of the walk is left to take
what the frame would have cached) removes the second and fifth, and gains nothing: 48,000 answers of 113,000
remain in the compiler project and the instructions are the base's (+0.1%).

## What an exact form needs

To be the walk that would be made, an answered frame has to leave what the walked one leaves, or be refused
where that could be taken: the shared flow nodes its walk would have cached (the entry would carry them, and
they are that walk's only if no shared node of its own graph was cached before it began), no `flowTypeCache`
write and no expression check inside a kept frame (counted like the reads are), upstream's kept walk left as
it would be (an entry's steps, an upper bound, below the 16 at which a walk looks one up). The six cases are
the gate for it, with the memo off as the oracle, before any project is.
