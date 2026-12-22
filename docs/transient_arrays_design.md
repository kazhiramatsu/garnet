# Transient arrays

Session 376. An array that no heap cell ever referred to is dead when the function that made it
returns, or the caller it was returned to. This gives such an array's memory back at that return,
without a collection: the next array made takes the cell.

## State: built, right, too slow; not merged

Branch `s376-transient-arrays` (Session 376). tsc-ts on one thread, plain builds, against the commit
the branch starts from (`11dc3da`), the same 25 outputs:

| project | peak MB | instructions | cycles (best run) |
|---|---|---|---|
| compiler | 227 -> 216 | x1.049 | x1.064 |
| vue | 370 -> 349 | x1.041 | x1.038 |
| effect | 592 -> 554 | x1.042 | x1.049 |

It saves 5 to 6% of the peak and costs 4 to 6% of the time, so it is not merged. The arrays themselves
cannot cost that (over 500 instructions for each one the compiler project makes): the hooks do. The
generated C has 15 thousand keeps, 5.6 thousand marks and 9 thousand releases, and **5205 of the
analysis's keeps are before a `LoadField`**: the flow takes a method's result for an array wherever a
method of that name returns one, so locals that hold objects and strings are in it, and an object's
every field read tests its header. What to do first:

1. a field read is a keep only where the receiver may be an array: a class instance's layout says it is
   none, and an array's named property goes through an accessor only when `Array.prototype` has one (the
   runtime keeps the receiver there already);
2. the callees of a call by name from the receiver's class, and no by-name result where the classes
   that share the name do not all return arrays;
3. what the hooks take away: frameless entries that leave at a keep, `pure`, tail calls;
4. a full log should be dropped (it stops logging instead, for the callees of a long loop as well).

Still missing beside the speed: the fixtures in the conformance suite, a gate that runs them in the
checking modes, the suite and the GC stress under `TSAOT_TRANSIENT_CHECK=1`, a review by an agent that
did not write it. `tests/transient_arrays/run.sh` runs the attack programs there are.

## Why

A compiler's check of one project makes its garbage in arrays. In tsc-ts's check of effect (one
thread, no collection: the young budget is 4 GB) 2.14 million array cells were made and 0.95 million
were alive at the end: 57 MB of dead cells and 13 MB of their storage, half of all the garbage of
the process. Two thirds of the dead arrays had never been stored anywhere: working lists, argument
lists, `[first]`, the result of a `filter` that a loop reads once. A generational collector takes
such cells cheaply, but only when it runs, and what a process touches between two collections is its
peak memory, page faults included (540 to 740 ns for 16 KB on the development machine).

The function knows better than the collector when these arrays are dead. What it cannot know at
compile time is *which* of its arrays were stored: `candidates.push(list)` behind a condition stores
one array in ten. So the decision is made at run time, by one byte of the array's header.

## The mechanism

- A **picked site** (an array literal, or a builtin that answers a new array) *logs* its array: the
  array's address goes on a stack of the isolate's, `tr_log`, and its header byte becomes
  `TS_TR_LOGGED`: "in the log, and no cell of the heap refers to it".
- Whatever may store a reference to a logged array is preceded by **`ts_tr_keep`**, which clears the
  byte. That is final: the array is an ordinary one from there on.
- A function that logs takes the log's length before its first allocation (`TS_TR_MARK`) and
  **`ts_tr_leave`**s before it returns: the entries at its mark and above whose byte still says
  `TS_TR_LOGGED` go back to the free cells of their size class, their element buffers to the
  payload's free lists. The array the function returns stays logged, as the entry at the mark: it is
  the caller's to give back.

**The invariant**: the byte `TS_TR_LOGGED` says that only words of the native stack hold the array's
address. A release that does not happen is harmless (the array is ordinary garbage), a mark that is
missing too, a site that is not logged too. *The one thing that must not be missing is a keep.*

The log is a stack, so an entry at a function's mark or above it was pushed by its activation or by
one it called. That holds after a drop as well (below): the entries are pushed again from 0, below
the marks taken before, and an entry that reaches such a mark was pushed after it.

## Where the keeps go: `analyzer/src/transient.rs`

A may-flow analysis over the whole program. `flow` holds for every function the locals that may hold
a logged array. It starts at the picked sites and follows

- copies, and the builtins that answer an operand (`sort`, `reverse`, `fill`);
- the arguments of the calls the program resolves, into the parameters of a function whose arguments
  nothing else sees (no `arguments`, no rest parameter, no coroutine);
- the results of the functions that may return one (`returning`), which are functions entered by a
  direct entry only: a closure, a class value's constructor and an accessor are entered by callers
  the analysis does not see and keep what they return, and the generic entry of any other function
  (which a call by name through the prototype, `call`, a bound method enter) keeps the result it
  forwards.

Any other use of a local in `flow` gets a keep before it. `uses` says for every instruction, by name,
which uses only *borrow* (an element read, a length, `===`, a push **into** the array, a spread of its
elements, a builtin that reads its receiver); an instruction or a builtin it does not list retains. A
new instruction does not compile until it is listed. A value read from a field, an element, a global
or a capture is never logged: it was kept when it was stored.

A site is not picked when every path after it keeps the array (`Kept`): the log would cost and gain
nothing. An async function's or a generator's frame is a heap cell: such a function has no sites, its
arguments are kept at the call and the results it receives as they arrive; so has the module
initialization, which runs once.

## Where the emitter writes them

The hooks belong to one *emitted body*, not to the IR: a function is emitted more than once (its wide
entry is a copy, a rehearsal finds the frameless helpers). `transient::enter` makes them for the body
at hand, by the address of the instruction, and `emit_inst` writes them around the instruction.

- **Marks**: `_tm` starts as "none", and is taken before the first logged allocation of each path (a
  path that allocates nothing pays nothing); in a function with a `try` it is taken at the start,
  since a local written after `setjmp` is not to be read after `longjmp`. A function whose arrays
  leave only by `return` (`return [a, b]`) needs none.
- **Releases**: before each `return` that a mark may come before. A `return` inside a `try` with a
  `finally` releases after the `finally` block has run.
- **The frameless entry** of a function (docs of `emit_entry_seq`) makes no array: it writes neither
  marks nor releases, and leaves for the body in full at an instruction with a keep.
- A function with any of these is not `pure` to the C compiler.
- **Completeness**: the emitter has paths that write an instruction's text without `emit_inst` (fused
  loops, a `return` under a `finally`). Each body records the keeps that were written; a body that
  misses one makes the program be emitted again without the pass, and says so (`[transient] off for
  this program`). `TSAOT_TRANSIENT_STRICT=1` makes it an error.

## The runtime

- `ts_tr_new4` / `ts_tr_new_lit` make a logged literal: a free cell of the size class if there is
  one, or the ordinary allocation. `ts_tr_log` takes the new array of a builtin (`slice`, `concat`,
  `map`, `filter`, `toSorted`, `split`, `new Array(n)`); it logs nothing in a program that has met a
  species constructor, a Proxy or a user's `Symbol.split`, whose answer may be an array that is not
  new.
- `tr_give_back` leaves to the collector an array something was done to that it would not undo: one
  that is old, has a property or a prototype of its own, is frozen or sparse, or has a block of its
  own.
- A free cell is an empty array without capacity: a stale word of the stack that names one still names
  an array for the conservative scan.
- **The log and the free cells are dropped where cells change hands**: at a collection (the young cells
  become old or go), at a `publish`, at a shared worker's start, and at an arena's begin, inside which
  nothing is logged (everything made there lives on). A full log (64 K entries: a frame that makes
  arrays in a loop and does not return) takes no more until that frame returns.
- **The runtime's own ways into user code** keep what they hand over, since the analysis counts the
  builtin as a borrow: an accessor's `this` (a getter on `Array.prototype` read through a hole), the
  species library's receiver and arguments, a method of a Proxy or a replaced one
  (`ts_method_dynamic`), the source of an iteration protocol.

## Checking it

`TSAOT_TRANSIENT_CHECK=1`, a run-time switch of every build: a cell that is given back is never used
again, its elements are unreadable memory, and a collection that reaches it from anything but a word of
the native stack names the array's allocation site and stops; one collection runs at exit. Together
with a small `TSAOT_GC_YOUNG_THRESHOLD` the stale reference is found within a few allocations of the
release. `tests/transient_arrays/run.sh` runs the lifetime attacks beside it in these modes against V8.
With the keeps taken out of the generated C, `escape_routes.ts` prints other values, and stops under the
check with the site's name.

`TSAOT_TRANSIENT_ARRAYS=0` (compile time) turns the pass off, `TSAOT_TRANSIENT_LOG=1` prints what it
picked, `tsaot <program.json> transient` lists every site and every keep.
