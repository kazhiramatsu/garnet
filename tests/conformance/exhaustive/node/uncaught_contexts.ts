import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
const als = new AsyncLocalStorage<number>();
process.on("uncaughtException", (e: Error) => { console.log(e.message, als.getStore()); });
als.run(1, () => setTimeout(() => { console.log(als.getStore()); throw new Error("in a context"); }, 1));
setTimeout(() => { console.log("outside", als.getStore()); new EventEmitter().emit("error", new Error("nobody listens")); }, 5);
console.log(process.hasUncaughtExceptionCaptureCallback());
setTimeout(() => { process.setUncaughtExceptionCaptureCallback((e) => console.log("captured", (e as Error).message)); console.log(process.hasUncaughtExceptionCaptureCallback());
  try { process.setUncaughtExceptionCaptureCallback(() => {}); } catch (e) { console.log((e as any).code, (e as Error).message); }
  try { process.setUncaughtExceptionCaptureCallback(5 as any); } catch (e) { console.log((e as any).code, (e as Error).message); }
  throw new Error("c"); }, 10);
setTimeout(() => { process.setUncaughtExceptionCaptureCallback(null); throw new Error("last"); }, 15);
export {};
