// tsc-ts's src/main.ts for the garnet build of upstream's current sources (an experiment): the same
// command line through upstream's `runEntry`; a worker runs this file again. Parse threads are shared
// workers (docs/published_graphs_design.md), checker threads get a young budget their run fits in.
import { arena } from 'garnet:arena';
import { endSharedPhase, sharesPostMessage, youngBudget } from 'garnet:shared';
import { availableParallelism, totalmem } from 'node:os';
import { Worker, isMainThread } from 'node:worker_threads';
import { runServer } from '../src/api/server.js';
import { memoryLimit } from '../src/compiler/parallel-check.js';
import { runEntry } from '../src/entry.js';
import type { ThreadData } from '../src/compiler/thread-entry.js';

const checkerYoungMb = 256;
let checkerBudgetMb = checkerYoungMb;
let budgetProgram: unknown = undefined;

function budgetForChars(totalChars: number): number {
  const baseMb = Math.min(512, Math.max(checkerYoungMb, Math.ceil(totalChars / 40000)));
  const perCpuCapMb = Math.max(
    checkerYoungMb,
    Math.floor(totalmem() / (1024 * 1024 * Math.max(1, availableParallelism()) * 2)),
  );
  return Math.min(perCpuCapMb, baseMb);
}

/**
 * A thread: a worker running this file. With `together` it is not started here but by
 * `Worker.startTogether`, with the other threads of its kind.
 */
function spawnThread(data: ThreadData, together = false): Worker {
  if (data.kind === 'check' || data.kind === 'check-wait') {
    if (data.kind === 'check-wait') {
      checkerBudgetMb = budgetForChars(data.totalChars);
    } else {
      const program = data.program;
      if (program !== undefined && program !== budgetProgram) {
        budgetProgram = program;
        let totalChars = 0;
        for (const file of program.getSourceFiles()) totalChars += file.end;
        checkerBudgetMb = budgetForChars(totalChars);
      }
    }
    return new Worker(new URL(import.meta.url), {
      workerData: data,
      resourceLimits: { maxYoungGenerationSizeMb: checkerBudgetMb },
      start: !together,
    });
  }
  if (data.kind === 'parse') {
    return new Worker(new URL(import.meta.url), {
      workerData: data,
      shared: true,
      resourceLimits: sharesPostMessage ? { maxYoungGenerationSizeMb: 512 } : undefined,
      start: !together,
    });
  }
  return new Worker(new URL(import.meta.url), { workerData: data, shared: false, start: !together });
}

/**
 * A one-shot compile keeps most of what it makes until it exits: collected as it goes, one thread spends a
 * tenth of its cycles marking the same live objects. Its main thread gets a young generation the run fits in.
 * Not the runs that compile again and again, whose earlier programs die, and not a machine whose share would
 * be too small to hold the run: a late collection of a large nursery costs more than the small ones.
 */
function budgetMainThread(args: readonly string[]): void {
  for (const arg of args) {
    if (arg === '--api' || arg === 'doctor' || /^--?(?:w|watch|b|build)$/i.test(arg)) return;
  }
  const budgetMb = Math.min(4096, Math.floor(memoryLimit() / (8 * 1024 * 1024)));
  if (budgetMb >= 1024) youngBudget(budgetMb);
}
if (isMainThread) budgetMainThread(process.argv.slice(2));

// `runEntry` takes the arguments after the second with the patches (the threads started together, a parse
// thread's work on a file in an arena: docs/arena_design.md, and worker pre-warming when OS threads share
// published graphs across postMessage).
(
  runEntry as (
    spawn: typeof spawnThread,
    api: typeof runServer,
    together: (workers: readonly Worker[]) => void,
    scope: <T>(work: () => T) => T,
    prewarm: boolean,
    endShared: (youngMb?: number) => void,
  ) => void
)(spawnThread, runServer, (workers) => Worker.startTogether(workers), arena, sharesPostMessage, endSharedPhase);
