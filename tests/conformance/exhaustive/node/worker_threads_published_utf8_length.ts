// Buffer.byteLength of published non-ASCII strings measured by two OS-thread workers at once and by the main thread:
// the length was cached in the shared string's cell (its flags and a word of it), unsynchronized, where a reader could
// see the flag before the length. A reader keeps it beside now. tests/threads_gate.sh runs this under the threads.
// Session 374's review.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { publish } from "garnet:shared";
import { Buffer } from "node:buffer";
const N = 3000;
if (isMainThread) {
  const texts: string[] = [];
  for (let i = 0; i < N; i++) texts.push("é".repeat(i % 7 + 1) + "→" + i + "ü".repeat(i % 5));
  const shared = publish({ texts });
  let done = 0;
  const outs: string[] = [];
  for (let k = 0; k < 2; k++) {
    const w = new Worker(new URL(import.meta.url), { workerData: { texts: shared.texts, k } });
    w.on("message", (m: string) => {
      outs.push(m);
      if (++done === 2) {
        let sum = 0;
        for (const t of shared.texts) sum += Buffer.byteLength(t);
        outs.sort();
        console.log(outs.join("\n"));
        console.log("main", sum);
      }
    });
  }
} else {
  const d = workerData as { texts: string[]; k: number };
  let sum = 0;
  for (let r = 0; r < 3; r++) for (const t of d.texts) sum += Buffer.byteLength(t);
  parentPort!.postMessage("worker " + d.k + " " + sum);
}
