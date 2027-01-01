// What nothing caught: the 'exit' event, the status, and that the text goes to stderr. Each case runs in a process of its own.
import { spawnSync } from "node:child_process";
const cases: { [name: string]: () => void } = {
  timer: () => { process.on("exit", (c) => console.log("exit", c)); setTimeout(() => { throw new Error("x"); }, 1); setTimeout(() => console.log("never"), 5); },
  status: () => { process.exitCode = 9; process.on("exit", (c) => { console.log("exit", c, process.exitCode); process.exitCode = 4; }); setTimeout(() => { throw 5; }); },
  listener: () => { process.on("uncaughtException", () => { throw new Error("again"); }); process.on("exit", (c) => console.log("exit", c)); setTimeout(() => { throw new Error("first"); }, 1); },
  exit: () => { process.on("exit", (c) => { console.log("exit", c); throw new Error("in exit"); }); },
  exitTaken: () => { process.on("uncaughtException", (e: Error, o: string) => console.log("taken", e.message, o)); process.on("exit", (c) => { console.log("exit", c); throw new Error("in exit"); }); },
  beforeExit: () => { process.on("beforeExit", () => { throw new Error("before"); }); process.on("exit", (c) => console.log("exit", c)); },
  rejection: () => { process.on("exit", (c) => console.log("exit", c)); Promise.reject(new TypeError("r")); process.nextTick(() => console.log("tick")); },
  rejectionListener: () => { process.on("unhandledRejection", () => { throw new Error("handler"); }); process.on("exit", (c) => console.log("exit", c)); Promise.reject(1); },
  deep: () => { process.on("uncaughtException", (e: Error) => console.log("taken", e.name)); const f = (n: number): number => f(n + 1) + 1; setTimeout(() => console.log("after"), 2); setTimeout(() => f(0), 1); },
  module: () => { process.nextTick(() => console.log("tick")); Promise.resolve().then(() => console.log("job")); process.on("exit", (c) => console.log("exit", c)); throw new Error("m"); },
};
const name = process.argv[process.argv.length - 1];
if (name in cases) cases[name]();
else for (const k of Object.keys(cases)) {
  const r = spawnSync(process.execPath, process.argv.slice(1).concat(k), { encoding: "utf8" });
  console.log(k, r.status, JSON.stringify(r.stdout), r.stderr.length > 0);
}
export {};
