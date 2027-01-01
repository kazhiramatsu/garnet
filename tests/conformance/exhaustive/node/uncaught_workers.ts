// a message handler that throws: a listener takes it, and the messages behind it are still delivered
import { Worker, isMainThread, parentPort } from "node:worker_threads";
if (isMainThread) {
  process.on("uncaughtException", (e: Error, o: string) => console.log("main got", e.message, o));
  const w = new Worker(new URL(import.meta.url)); let n = 0;
  w.on("message", (m: number) => { console.log("message", m); n += m; if (m === 1) throw new Error("in a message handler"); });
  w.on("error", (e: Error) => console.log("error", e.name, e.message));
  w.on("exit", (c) => console.log("exit", c, n));
} else { for (const i of [1, 2, 3]) parentPort!.postMessage(i); setTimeout(() => { throw new RangeError("of the worker"); }, 5); }
export {};
