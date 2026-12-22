// The elements of a typed array and the code units of a string read and stored by a number at sites whose static type
// does not say what the receiver is (`Buffer`, `any`): every index used to become a property name of the run, and more
// than a million of them ended a program under the OS-thread workers (tests/threads_gate.sh runs this file there too).
import { Buffer } from "node:buffer";
function fails(f: () => unknown): string { try { return String(f()); } catch (e) { return (e as Error).constructor.name + ": " + (e as Error).message; } }
function sum(b: Buffer): number { let s = 0; for (let i = 0; i < b.length; i++) s = (s + b[i]! * (1 + (i & 7))) | 0; return s; }
function sumAny(b: any): number { let s = 0; for (let i = 0; i < b.length; i++) s = (s + b[i] * (1 + (i & 7))) | 0; return s; }
function units(s: any): number { let n = 0; for (let i = 0; i < s.length; i++) if (s[i] === "é") n++; return n; }
function main(): void {
  const out: unknown[] = [];
  const text = "abcdefgh é ".repeat(110_000);
  const bytes = Buffer.from(text, "utf8");
  out.push([bytes.length, sum(bytes), sumAny(bytes), units(text)].join("|"));
  const keys: any[] = [0, 1, 3, 4, 5, -1, -0, 1.5, NaN, Infinity, -Infinity, 2 ** 32 - 2, 2 ** 32 - 1, 2 ** 32, 2 ** 53, 1e21, 5000];
  const views: any[] = [Buffer.from([7, 8, 9, 10]), new Uint8Array([1, 2, 3, 4]), new Float64Array([0.5, -0, NaN, 1e300]), new Int16Array([-1, 2, -3, 4]).subarray(1), new Uint8ClampedArray(2), new BigInt64Array([1n, -2n]), "héé", ""];
  for (const v of views) {
    out.push(keys.map((k) => String(v[k])).join(","));
    if (typeof v !== "string") out.push(keys.map((k) => k in v).join(","));
  }
  for (const v of views) {
    if (typeof v === "string") continue;
    const big = v instanceof BigInt64Array;
    for (const k of keys) out.push(fails(() => { v[k] = big ? 300n : 300.7; return v[k]; }));
    for (const k of [0, 1.5, 9]) for (const x of [big ? 5 : 5n, "6", undefined, null, true, { valueOf() { out.push("valueOf"); return big ? 3n : 3; } }]) out.push(fails(() => { v[k] = x; return v[k]; }));
    out.push(Object.keys(v).join(","));
  }
  // A string's prototype answers what the string has not; a view's does not.
  (String.prototype as any)[7] = "proto7";
  (Uint8Array.prototype as any)[7] = "proto7";
  const s: any = "abc", u: any = new Uint8Array(3);
  out.push(s[2], s[7], u[7], 7 in u);
  delete (String.prototype as any)[7];
  delete (Uint8Array.prototype as any)[7];
  // A number that is no index of a view through a string key, and a store there.
  const f: any = new Float32Array(2), g: any = new BigUint64Array(1);
  f["1"] = 2.5; f["1.5"] = 9; f["-0"] = 9; g["0"] = 7n; g["1.5"] = 7n;
  out.push(f["1"], f["1.5"], f["-0"], f["01"], g["0"], fails(() => { g["1.5"] = 7; return "no"; }), Object.keys(f).join(","), Object.keys(g).join(","));
  console.log(out.map(String).join("\n"));
}
main();
