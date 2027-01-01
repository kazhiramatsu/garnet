// A string, null, a boolean or an object out of an `any` behind the type number: what it is goes with it, through calls,
// fields and loops, and `+` joins where it joins.
function id(x: any): any { return x; }
function add(n: number): number { return n + 1; }
function sub(n: number): number { return n - 1; }
function cmp(n: number, m: number): boolean { return n < m; }
class B { v: number; constructor(v: number) { this.v = v; } inc(): number { return this.v + 1; } }
function casts(): void { const w = id(null) as number; console.log(w - 1, w + 1); const q: number = id("7"); console.log(q - 1, q + 1); }
function main() {
  casts();
  const n: number = id("5"); console.log(n, typeof n, n + 1, 1 + n, n - 1, n * 2, n + n, n === 5, n == 5, n > 4);
  const z: number = id(null); console.log(z, typeof z, z + 1, z * 2, z === null, z == 0);
  const t: number = id(true); console.log(t, typeof t, t + 1);
  const ob: number = id({ valueOf() { return 7; } }); console.log(typeof ob, ob + 1, ob * 2);
  console.log(add(id("5")), sub(id("5")), add(id(null)), sub(id(null)), cmp(id("10"), id("9")), cmp(id("10"), 9));
  const b = new B(id("8")); console.log(b.v, typeof b.v, b.inc(), b.v + 1); b.v = id(null); console.log(b.v, b.inc());
  let s = 0; for (const q of id(["1", 2, null]) as number[]) s += q; console.log(s);
  let i: number = id("3"); i++; console.log(i); let j: number = id("3"); j += 2; console.log(j);
}
main();
