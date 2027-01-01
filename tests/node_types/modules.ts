// A project with `@types/node` (tests/node_types_gate.sh): its declarations of the Node modules won over lib/node's
// modules, and every name imported from one was a ReferenceError.
import fs, { readFileSync, existsSync, type Stats } from "node:fs";
import * as fsp from "fs/promises";
import path from "path";
import { EventEmitter, once } from "node:events";
import { Buffer as B } from "buffer";
import { Readable, Transform, type TransformCallback } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import os from "node:os";
import util, { promisify } from "node:util";
import assert from "node:assert";
import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingMessage } from "node:http";   // (no such module in lib/node: nothing of it is left at run time)
import { setTimeout as sleep } from "node:timers/promises";

class Bus extends EventEmitter { count = 0; fire(n: number): boolean { this.count += n; return this.emit("fire", n); } }
const bus = new Bus(); bus.on("fire", (n: number) => console.log("fired", n + 1)); console.log(bus.fire(4), bus.count, bus instanceof EventEmitter, bus.listenerCount("fire"));
const me = fileURLToPath(import.meta.url.startsWith("file:") ? "file:///a/b.ts" : "file:///a/b.ts"); console.log(path.basename(me), path.join("a", "..", "b"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nt1-")); const file = path.join(tmp, "x.txt");
fs.writeFileSync(file, "héllo"); const text: string = readFileSync(file, "utf8"); const raw: Buffer = readFileSync(file); console.log(text, raw.length, raw.toString("hex"), existsSync(file));
const st: Stats = fs.statSync(file); console.log(st.size + 1, st.isFile());
try { fs.readFileSync(path.join(tmp, "none")); } catch (e) { const err = e as NodeJS.ErrnoException; console.log(err.code, err instanceof Error); }
const b: Buffer = B.from("abc"); console.log(Buffer.concat([b, Buffer.from([1, 2])]).length, B.isBuffer(b), b.subarray(1).toString());
class Upper extends Transform { _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback): void { done(null, chunk.toString().toUpperCase()); } }
let timer: NodeJS.Timeout | undefined; timer = setTimeout(() => console.log("never"), 1000); clearTimeout(timer);
const env: NodeJS.ProcessEnv = { ...process.env, A: "1" }; console.log(env.A, typeof process.env.HOME, process.argv.length > 0);
const als = new AsyncLocalStorage<{ id: number }>(); als.run({ id: 7 }, () => console.log(als.getStore()!.id + 1));
console.log(createHash("sha256").update("x").digest("hex").slice(0, 8), util.format("%s=%d", "a", 1), util.inspect({ a: [1] }));
assert.strictEqual(1, 1); try { assert.equal(1, 2, "no"); } catch (e) { console.log((e as Error).message); }
const urlOf = (req: IncomingMessage): string => req.url ?? "none"; console.log(urlOf({ url: "/q" } as IncomingMessage));
async function main(): Promise<void> {
  console.log((await fsp.readFile(file, "utf8")).length, (await promisify(fs.stat)(file)).size);
  const out: string[] = []; const up = new Upper(); up.on("data", (d: Buffer) => out.push(d.toString()));
  await pipeline(Readable.from(["a", "b"]), up); console.log(out.join(""));
  setTimeout(() => bus.emit("later", 3), 1); const [v] = await once(bus, "later"); console.log(v + 1); await sleep(1);
 fs.rmSync(tmp, { recursive: true });
}
await main();
