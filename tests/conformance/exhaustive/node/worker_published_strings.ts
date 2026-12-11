// A string a shared worker published is read by every process that shares the worker's region and written
// by none of them: what a reader caches of a string (its UTF-8 length, the id of the property it names)
// stays the reader's own. Two plain workers use the same published string as a property name, each after
// naming a different number of properties of its own, so the ids they give it differ: the second must not
// find the first's (it named another property with it, silently). Node copies the strings; the values agree.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { publish } from "garnet:shared";

type Made = { key: string; text: string };
type Job = { kind: string; key: string; text: string; names: number; tag: string };

/** `names` properties of this process's own, then the published string as one more. */
function use(job: Job): string {
  const o: Record<string, string> = {};
  for (let i = 0; i < job.names; i++) o["own_" + job.tag + "_" + i] = String(i);
  o[job.key] = job.tag;
  const keys = Object.keys(o);
  const again: Record<string, number> = {};
  again[job.key] = keys.length;
  return [
    job.tag,
    keys.length,
    keys[keys.length - 1] === job.key,
    o[job.key],
    Object.keys(again)[0] === job.key,
    Buffer.byteLength(job.text),
    Buffer.byteLength(job.text),
    job.text.length,
  ].join(" ");
}

if (isMainThread) {
  const out: string[] = [];
  const shared = { workerData: { kind: "make", key: "", text: "", names: 0, tag: "" }, shared: true };
  const maker = new Worker(new URL(import.meta.url), shared);
  maker.on("message", (made: Made) => {
    // (the main thread names no property with the string before the workers do: they would start with its id)
    out.push(["main", Buffer.byteLength(made.text), Buffer.byteLength(made.text), made.text.length, made.key.length].join(" "));
    const first = new Worker(new URL(import.meta.url), {
      workerData: { kind: "use", key: made.key, text: made.text, names: 3, tag: "a" },
    });
    first.on("message", (line: string) => {
      out.push(line);
      const second = new Worker(new URL(import.meta.url), {
        workerData: { kind: "use", key: made.key, text: made.text, names: 40, tag: "b" },
      });
      second.on("message", (later: string) => {
        out.push(later);
        out.push(use({ kind: "use", key: made.key, text: made.text, names: 7, tag: "main again" }));
        for (const line of out) console.log(line);
      });
    });
  });
} else {
  const job = workerData as Job;
  if (job.kind === "make") {
    // made here, at run time: a name no process has seen, and a text that is not ASCII
    const key = ["published", "name", String(40 + 2), "of", "the", "worker"].join("_");
    const text = "値".repeat(30) + "é" + String(key.length);
    parentPort!.postMessage(publish({ key, text }));
  } else parentPort!.postMessage(use(job));
}
