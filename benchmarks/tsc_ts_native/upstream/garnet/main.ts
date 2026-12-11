// tsc-ts's src/main.ts for the garnet build of upstream's current sources (an experiment): the same
// command line through upstream's `runEntry`; a worker runs this file again. Parse threads are shared
// workers (docs/published_graphs_design.md), checker threads get a young budget their run fits in.
import { arena } from 'garnet:arena';
import { availableParallelism, totalmem } from 'node:os';
import { Worker } from 'node:worker_threads';
import { runServer } from '../src/api/server.js';
import { runEntry } from '../src/entry.js';
import type { ThreadData } from '../src/compiler/thread-entry.js';

const checkerYoungMb = 128;
let checkerBudgetMb = checkerYoungMb;
let budgetProgram: unknown = undefined;

/**
 * A thread: a forked child running this file. With `together` it is not started here but by
 * `Worker.startTogether`, with the other threads of its kind (the patch `0001`: one fork of this process,
 * which forks them, instead of a fork for each that keeps this thread most of a millisecond).
 */
function spawnThread(data: ThreadData, together = false): Worker {
  if (data.kind === 'check') {
    const program = data.program;
    if (program !== undefined && program !== budgetProgram) {
      budgetProgram = program;
      let totalChars = 0;
      for (const file of program.getSourceFiles()) totalChars += file.text.length;
      const baseMb = Math.min(512, Math.max(checkerYoungMb, Math.ceil(totalChars / 40000)));
      const perCpuCapMb = Math.max(
        checkerYoungMb,
        Math.floor(totalmem() / (1024 * 1024 * Math.max(1, availableParallelism()) * 2)),
      );
      checkerBudgetMb = Math.min(perCpuCapMb, baseMb);
    }
    return new Worker(new URL(import.meta.url), {
      workerData: data,
      resourceLimits: { maxYoungGenerationSizeMb: checkerBudgetMb },
      start: !together,
    });
  }
  return new Worker(new URL(import.meta.url), { workerData: data, shared: data.kind === 'parse', start: !together });
}

// `runEntry` takes the arguments after the second with the patches (the threads started together, a parse
// thread's work on a file in an arena: docs/arena_design.md); upstream's own ignores them.
(
  runEntry as (
    spawn: typeof spawnThread,
    api: typeof runServer,
    together: (workers: readonly Worker[]) => void,
    scope: <T>(work: () => T) => T,
  ) => void
)(spawnThread, runServer, (workers) => Worker.startTogether(workers), arena);
