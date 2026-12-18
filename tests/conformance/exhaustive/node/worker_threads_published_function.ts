// A published function whose prototype was not made yet (garnet makes a function's prototype when something first
// reads it), read by an OS-thread worker that shares the graph: the worker made the prototype in its own heap and wrote
// it into the shared function, and once the worker exited the main thread's `F.prototype` was one of its own later
// objects. The publishing thread makes it now, and publishes it with the function. tests/threads_gate.sh runs this
// under the threads (the fork workers copy the graph). Session 374's review.
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { publish, sharesPostMessage } from "garnet:shared";
function Point(this: any, x: number) { this.x = x; }
interface G { make: any; tag: string }
function use(g: G): string {
  const p = new g.make(5);
  return [p.x, typeof g.make.prototype, Object.getPrototypeOf(p) === g.make.prototype, Object.getOwnPropertyNames(g.make.prototype).join("+"), g.make.prototype.constructor === g.make].join(",");
}
if (isMainThread) {
  const g: G = publish({ make: Point, tag: "t" });
  const after = (): void => {
    const junk: any[] = [];
    for (let i = 0; i < 200000; i++) junk.push({ a: i, b: "s" + i, c: [i] });   // reuse what the worker released
    console.log("main after", use(g), junk.length);
  };
  if (sharesPostMessage) {
    const w = new Worker(new URL(import.meta.url));
    w.on("message", (m: string) => console.log("worker", m));
    w.on("exit", after);
    w.postMessage(g);
  } else {
    console.log("worker", use(g));   // what a worker that shares the graph computes
    after();
  }
} else {
  parentPort!.once("message", (g: G) => {
    const r = use(g);
    const junk: any[] = [];
    for (let i = 0; i < 50000; i++) junk.push({ i });   // the worker's own young collections
    parentPort!.postMessage(r);
    parentPort!.close();
  });
}
