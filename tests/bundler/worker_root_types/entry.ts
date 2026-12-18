// A root module that starts a worker of its own module and exports no value: the exporter puts its body in a block
// that a worker thread skips (each OS-thread worker runs the module initialization). Its interfaces and type aliases
// name the body's classes and enums, so they go into the block too ("Cannot find name 'Job'" until Session 374), an
// interface merges with the class there, and an enum of the block is read by a callback after it (undefined until
// Session 374: a block's enum was not captured).
import { Worker } from "node:worker_threads";
class Job { constructor(public id: number) {} }
type JobList = Job[];
interface Reply { n: number; tag: Kind }
interface Job { extra?: number }
enum Kind { Small = 1, Big = 2 }
const jobs: JobList = [new Job(1), new Job(2)];
jobs[0].extra = 5;
const w = new Worker(new URL("./worker.mjs", import.meta.url));
w.on("message", (m: Reply) => { console.log("got", m.n, m.tag, jobs.length, jobs[0].extra, Kind[m.tag]); void w.terminate(); });
w.postMessage(21);
