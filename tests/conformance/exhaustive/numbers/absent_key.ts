// A key that a record does not have: its type says number, the value is undefined, and what reads it sees that.
const d: Record<string, number> = { a: 1 };
const o: {
  [k: string]: number;
} = { a: 1 };
interface Mixed {
  [k: string]: number;
  known: number;
}
const m: Mixed = { known: 5 };
const k = "zz";
console.log(1, d.zz, d["zz"], d[k], o.zz, m.zz, m.known, d.a);
console.log(2, typeof d.zz, typeof d["zz"], d.zz === undefined, d["zz"] === undefined);
const x = d.zz;
const y = d["zz"];
const z = d[k];
console.log(3, x, y, z, typeof x, typeof y, typeof z);
let v = d.zz;
v = d.a;
console.log(4, v);
function f(r: Record<string, number>): number { return r.zz; }
function g(r: Record<string, number>): number { return r["zz"]; }
console.log(5, f(d), g(d), f(d) ?? "none", g(d) ?? "none");
console.log(6, d.zz ?? 7, d["zz"] ?? 7, d.zz || 8, (d.zz ?? 1) + 1, d.zz + 1, d["zz"] + 1);
if (d.zz)
  console.log("yes");
else
  console.log(7, "no");
if (d.zz == null)
  console.log(8, "null");
else
  console.log(8, "value");
d.n = d.n + 1;
console.log(9, d.n);
d.c = (d.c ?? 0) + 1;
d.c++;
d.c += 2;
console.log(10, d.c);
d.q ??= 4;
console.log(11, d.q, "q" in d);
const { zz, a } = d;
console.log(12, zz, a);
const b: Record<string, boolean> = {};
const s: Record<string, string> = {};
console.log(13, b.zz, s.zz, b["zz"], s["zz"], d?.zz);
console.log(14, [d.zz, d.a], { p: d.zz }, `${d.zz}`, String(d.zz), JSON.stringify({ p: d.zz, r: d.a }));
