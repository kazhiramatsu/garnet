// tsc-ts's src/main.ts for the garnet build of upstream's current sources (an experiment): the same
// command line through upstream's `runEntry`; a worker runs this file again. Parse threads are shared
// workers (docs/published_graphs_design.md), checker threads get a young budget their run fits in.
import { availableParallelism, totalmem } from 'node:os';
import { Worker } from 'node:worker_threads';
import { runServer } from '../src/api/server.js';
import { runEntry } from '../src/entry.js';
import type { ThreadData } from '../src/compiler/thread-entry.js';

const checkerYoungMb = 128;
let checkerBudgetMb = checkerYoungMb;
let budgetProgram: unknown = undefined;

function spawnThread(data: ThreadData): Worker {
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
    });
  }
  return new Worker(new URL(import.meta.url), { workerData: data, shared: data.kind === 'parse' });
}

runEntry(spawnThread, runServer);
