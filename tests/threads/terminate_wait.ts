// terminate() of a worker blocked in Atomics.wait, and a worker that ends while its own worker waits there. Under the
// OS-thread workers terminate() was a message in the worker's inbox, which a thread blocked in Atomics.wait never
// reads: terminate() never settled, and a parent that exited joined its child forever. The waiters of a terminated
// worker are woken now. (A worker in a synchronous loop that never returns is not interrupted.) tests/threads_gate.sh
// runs this, under the threads only: a fork worker cannot be notified, so an unbounded Atomics.wait is refused there.
// Session 374's review.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
type Job = { kind: "waiter"; sab: SharedArrayBuffer; report: boolean } | { kind: "outer"; sab: SharedArrayBuffer };
const job = workerData as Job | null;
if (isMainThread) {
  const log: string[] = [];
  let pending = 3;
  const finish = (line: string): void => { log.push(line); if (--pending === 0) { log.sort(); console.log(log.join("\n")); } };
  const w = new Worker(new URL(import.meta.url), { workerData: { kind: "waiter", sab: new SharedArrayBuffer(16), report: true } });
  w.on("message", (m: string) => { log.push("worker says " + m); w.terminate().then((code: number) => finish("terminated " + code)); });
  w.on("exit", (code: number) => finish("exit event " + code));
  const o = new Worker(new URL(import.meta.url), { workerData: { kind: "outer", sab: new SharedArrayBuffer(8) } });
  o.on("exit", (code: number) => finish("outer exit " + code));
} else if (job!.kind === "outer") {
  const inner = new Worker(new URL(import.meta.url), { workerData: { kind: "waiter", sab: job!.sab, report: true } });
  inner.on("message", () => process.exit(0));   // the outer worker ends while its worker waits
} else {
  parentPort!.postMessage("waiting");
  const r = Atomics.wait(new Int32Array(job!.sab), 0, 0);
  parentPort!.postMessage("woke " + r);
}
