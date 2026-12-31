// Reads that no site's cache answers go to one table by layout and key (ts_rt.c, ts_get). Each step below first
// makes the table know where a key is, then changes what the read must answer.
function read(o: any, k: any): any { return o[k]; }
function named(o: any): any { return o.m; }

const keys: string[] = [];
for (let i = 0; i < 40; i++) keys.push("p" + i);
const big: any = {};
for (let i = 0; i < 40; i++) big[keys[i]] = i * 10;

function sweep(o: any): string {
  let sum = 0, other = "";
  for (let round = 0; round < 3; round++)
    for (const k of keys) { const v = read(o, k); if (typeof v === "number") sum += v; else other += String(v) + ","; }
  return sum + " " + other;
}
console.log(sweep(big));

// the same layout, another object: its own values
const twin: any = {};
for (let i = 0; i < 40; i++) twin[keys[i]] = i;
console.log(sweep(twin), sweep(big));

// a data property becomes an accessor, and a string
let calls = 0;
Object.defineProperty(twin, "p3", { get() { calls++; return this.p4 + 1000; }, configurable: true, enumerable: true });
twin.p5 = "five";
console.log(sweep(twin), calls, sweep(big));

// deleted, added again at the end, and gone for good
delete big.p7;
console.log(sweep(big));
big.p7 = 7;
delete big.p8;
console.log(sweep(big), read(big, "p8"), "p8" in big);

// an inherited value, hidden by an own one and back
const base: any = { p1: "base" };
const child: any = Object.create(base);
for (let i = 0; i < 6; i++) child["c" + i] = i;
for (let i = 0; i < 3; i++) console.log(read(child, "p1"), read(child, "c" + i), read(child, "none"));
child.p1 = "own";
console.log(read(child, "p1"));
delete child.p1;
base.none = "now";
console.log(read(child, "p1"), read(child, "none"));

// one named site over many layouts, class instances and other values among them
class M { m = "class"; }
class N { get m(): string { return "getter"; } }
const all: any[] = [new M(), new N(), [1], "text", 5, () => 1];
for (let i = 0; i < 30; i++) { const o: any = {}; for (let j = 0; j <= i % 10; j++) o["f" + i + "_" + j] = j; o.m = i; all.push(o); }
Object.freeze(all[10]);
Object.seal(all[11]);
let text = "";
for (let round = 0; round < 2; round++) for (const o of all) text += String(named(o)) + " ";
console.log(text);

// integers that stop being integers, and keys that are not strings
const counts: any = { m: 1, n: 2 };
for (let i = 0; i < 20; i++) { counts.m += 0.5; if (named(counts) !== 1 + (i + 1) / 2) console.log("wrong", i); }
const sym = Symbol("s");
counts[sym] = "symbol"; counts[7] = "seven";
console.log(read(counts, sym), read(counts, 7), read(counts, "7"), read(counts, "m"));
for (const gone of [null, undefined]) try { read(gone, "p1"); } catch (e) { console.log((e as Error).message); }
