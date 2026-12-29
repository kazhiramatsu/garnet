# Modules held up by a top-level await

Session 378. `exporter/exporter.ts` (`computeModuleOrder`, `evaluationDeps`, `asyncGraph`), `runtime/ts_rt.c` ("module evaluation"),
fixtures `tests/bundler/tla_*`.

## The defect

An asynchronous module was an async function given the promises of the modules it imports, which it awaited (`Promise.all` for more than
one) before its statements. Three things were wrong, all silent:

1. **A module outside an import cycle waited for the member it names, not for the cycle.** `cycle` imports `leaf` and back, both
   await, `observer` imports `leaf`: `observer` ran when `leaf` had finished, while `cycle` still awaited, and could read what `cycle` had
   not declared yet. A member that does not await itself was not waited for at all.
2. **`import()` of a module still evaluating resolved at once**: `(await import("./slow")).x` was undefined.
3. **The order of modules behind one await was the promises'**, a few ticks late for each level, where V8 runs them in one job.

## The design: ECMA-262's algorithms over a record per module

The runtime has a cyclic module record (`IR_*`: status, cycle root, evaluation order, pending dependencies, parents, evaluation promise) for
each module `import()` can reach, and now for each module of the static graph that awaits or depends on one that does. The functions
carry the specification's names in their comments: InnerModuleEvaluation (`import_inner`), ExecuteAsyncModule, AsyncModuleExecutionFulfilled and
Rejected, GatherAvailableAncestors, Evaluate.

- **The static graph's walk is the compiler's.** `computeModuleOrder` is InnerModuleEvaluation's depth-first walk, so it also finds each
  cycle's root (`cycleRoots`). `evaluationDeps` names what a module waits for: a module of another cycle is replaced by its root, a
  member of the module's own cycle stays itself (the root in its place would wait for the module that waits for it: a deadlock).
- **Only the asynchronous modules leave `__module_init`** (`asyncGraph`): each is a function of its own, as a lazy module's is, and
  `import.start` stands at its place in the order. A synchronous module's statements stay in place. A program whose static graph
  has no asynchronous module but the entry compiles to what it did before.
- **What only `import()` reaches is walked at run time**, because its roots depend on where the program enters: the first member asked
  for is the root. A lazy module's dependencies include the asynchronous modules of the static graph.
- **A completed dependency runs everything it held up in the same job**, in the order the walk reached them: no promise between two modules.
- **The entry's failure ends the program** even where a `catch` waits on an `import()` of the entry: the promise that is reported is one
  nothing handles (`import_entry_awaits`).
- **Dead zones**: a synchronous module waits for no asynchronous one, wherever the order has it, so `computeTdzBindings` looks at the
  synchronous modules' statements ahead of the asynchronous ones' too.
- **An await that never settles.** When the loop has nothing left, 'beforeExit' included, and the entry's promise is still pending, the runtime
  warns and the status is 13, unless `process.exitCode` holds one (`nh_run_exit_hook`): the 'exit' listeners get 13 and may set another.

## Gaps

- Two asynchronous modules of one cycle that do not wait for each other can read each other's bindings too early through a third; the
  dead-zone analysis takes their statements in the order of the walk.
- The warning for an await that never settles does not say where it is (Node: the file, the line and its text).
- Node's loader puts a few ticks of its own between the end of an evaluation and the settling of `import()`: work that races it by ticks
  sees another order (`docs/dynamic_import_design.md`).
