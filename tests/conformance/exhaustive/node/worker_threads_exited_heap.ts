// Workers started one after another under the OS-thread workers (each after the previous one exited), each building
// and checking objects with properties of their own; the main thread does the same at each exit. A worker that never
// collected left its pretenured cells (Array.prototype among them) unfinalized when it exited: their entries in the
// process-wide compact-extension table stayed, and the next isolate to make a cell at such an address freed through
// them (a fault in the main thread, an abort in a worker's start; node/worker_nested aborted the same way). The fork
// workers never shared the table; tests/threads_gate.sh runs this under the threads. Session 374's review.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
class Bag { a = 1; b = 2; }
function check(seed: number): string {
  const objs: any[] = [];
  for (let i = 0; i < 4000; i++) {
    const o: any = { i, s: "v" + i, t: seed };
    if (i % 3 === 0) o["k" + (i % 11)] = i * 2;
    const b: any = new Bag(); b["x" + (i % 5)] = i; b.y = seed;
    const arr: any = [i, i + 1]; arr.tag = "a" + i;
    objs.push(o, b, arr, Object.create(o));
  }
  let bad = 0, sum = 0;
  for (let i = 0; i < 4000; i++) {
    const o = objs[4 * i], b = objs[4 * i + 1], arr = objs[4 * i + 2], c = objs[4 * i + 3];
    if (o.i !== i || o.s !== "v" + i || o.t !== seed) bad++;
    if (i % 3 === 0 && o["k" + (i % 11)] !== i * 2) bad++;
    if (b["x" + (i % 5)] !== i || b.y !== seed || b.a !== 1) bad++;
    if (arr.tag !== "a" + i || arr[1] !== i + 1) bad++;
    if (c.i !== i) bad++;
    sum += o.i + b.y + arr[0];
  }
  return "seed " + seed + " bad " + bad + " sum " + sum;
}
if (isMainThread) {
  const out: string[] = [];
  const start = (k: number): void => {
    const w = new Worker(new URL(import.meta.url), { workerData: k });
    w.on("message", (m: string) => out.push(m));
    w.on("error", (e: Error) => out.push("error " + e.message));
    w.on("exit", (code: number) => {
      out.push("exit " + code + " / main " + check(100 + k));
      if (k < 7) start(k + 1); else console.log(out.join("\n"));
    });
  };
  start(0);
} else {
  parentPort!.postMessage(check(workerData as number));
}
