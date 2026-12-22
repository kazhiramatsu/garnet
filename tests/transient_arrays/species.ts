// A species constructor and a Proxy: a builtin's answer is not always a new array, and the receiver is the program's.
let sink = 0;
function churn(): void { for (let i = 0; i < 60; i++) { const a = [i, -1]; const b = [i, -2, -3]; const c = a.concat(b); sink += c.length + a[1]!; } }
const saved: any[] = [];
const shared: number[] = [];
class Listed extends Array<number> { sum(): number { let s = 0; for (const x of this) s += x; return s; } }
function Pool(this: unknown, _n: number): number[] { shared.length = 0; return shared; }
function viaSpecies(i: number): number { const a: any = [i, 1, 2]; a.constructor = { [Symbol.species]: Pool }; const b = a.map((x: number) => x + 1); const c = a.filter((x: number) => x > 0); return b.length + c.length; }
function viaListed(i: number): Listed { const l = new Listed(); l.push(i, 1, 2); const m = l.map(x => x * 2) as Listed; return m; }
function viaProxy(i: number): number { const a = [i, 3, 4]; const p = new Proxy(a, { get(t, k, r) { if (k === "length") saved.push(t); return Reflect.get(t, k, r); } }); const q = p.slice(1); const r = p.map(x => x + 1); return q.length + r.length; }
function plain(i: number): number { const a = [i, 5]; const b = a.slice(); const c = b.concat(a); return c.length; }
for (let i = 0; i < 20; i++) {
  sink += viaSpecies(i); churn();
  if (shared.length !== 2 + (i > 0 ? 1 : 0)) throw new Error("shared " + shared.length);
  const l = viaListed(i); churn(); sink += l.sum(); if (!(l instanceof Listed)) throw new Error("species");
  sink += viaProxy(i) + plain(i);
}
churn();
let h = 0; for (const a of saved) for (const x of a) h = (h * 31 + x) | 0;
console.log(sink, saved.length, h);
