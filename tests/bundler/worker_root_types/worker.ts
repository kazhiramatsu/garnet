import { parentPort } from "node:worker_threads";
parentPort!.on("message", (n: number) => { parentPort!.postMessage({ n: n * 2, tag: 2 }); });
