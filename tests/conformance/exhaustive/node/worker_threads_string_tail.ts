// Two worker threads append to the same published strings at once (`t + suffix`, each string built by `+=`: a view of
// a growable buffer). Under the OS-thread workers (TSAOT_THREADS=1, tsc-ts's default) both took the published buffer
// for their own live tail and appended in place: one result had the other's character, another the wrong length,
// and a string already returned changed afterwards. Only an isolate's own unpublished buffer is extended now.
// The fork workers never shared the buffer; tests/threads_gate.sh runs this under the threads with a collection at
// every allocation (which widens the window). Session 374's review.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { publish } from "garnet:shared";

type Job = { tails: string[]; flag: Int32Array; me: number };
const K = 1500;
const ROUNDS = 2;
if (isMainThread) {
  const sab = new SharedArrayBuffer(16);
  const flag = new Int32Array(sab);
  let done = 0;
  const results: string[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const tails: string[] = [];
    for (let i = 0; i < K; i++) {
      let s = "base-string-number-xxxx-" + i;
      s += "a"; s += "b"; s += "c";
      tails.push(s);
    }
    const shared = publish({ tails });
    for (let me = 0; me < 2; me++) {
      const w = new Worker(new URL(import.meta.url), { workerData: { tails: shared.tails, flag, me: round * 2 + me } });
      w.on("message", (m: string) => {
        results.push(m);
        done++;
        if (done === ROUNDS * 2) { results.sort(); for (const r of results) console.log(r); }
      });
    }
  }
} else {
  const job = workerData as Job;
  const mine = job.me % 2 === 0 ? 88 : 89;   // "X" / "Y"
  const suffix = String.fromCharCode(mine);
  const round = (job.me / 2) | 0;
  // a barrier: both threads of the round arrive, then both go
  Atomics.add(job.flag, round, 1);
  while (Atomics.load(job.flag, round) < 2) { /* spin */ }
  let bad = 0;
  const outs: string[] = [];
  for (let i = 0; i < job.tails.length; i++) {
    const t = job.tails[i];
    const r = t + suffix;
    outs.push(r);
    if (r.length !== t.length + 1 || r.charCodeAt(t.length) !== mine) bad++;
  }
  // and once more, after both threads are done with the first pass
  let bad2 = 0;
  for (let i = 0; i < outs.length; i++) {
    const r = outs[i];
    if (r.charCodeAt(r.length - 1) !== mine || r.length !== job.tails[i].length + 1) bad2++;
  }
  parentPort!.postMessage("round " + round + " worker " + (job.me % 2) + " bad " + bad + " " + bad2);
}
