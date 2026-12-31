// Number fields of a class that undefined reaches: read, stored, copied, walked over, and through the caches.
const m = new Map<string, number>([["a", 1.5]]);
function look(k: string): number { return m.get(k)!; }
class E {
  n: number;
  k: number;
  constructor(n: number) { this.n = n; this.k = n + 1; }
  bump(): void { this.k = this.k * 2; }
  copy(): E { return new E(this.n); }
}
class F extends E {
  z: number;
  constructor(n: number) { super(n); this.z = n * 2; }
}
class G {
  n: number;
  constructor(n: number) { this.n = n; }
}
const mk = (k: string): E => { const v = look(k); return new E(v); };
const es: E[] = [mk("a"), mk("b"), new F(look("a")), new F(look("zz"))];
for (const e of es) {
  console.log(1, e.n, e.k, e.n === e.k, e.n !== e.n, typeof e.n, e.n === undefined);
  e.bump();
  console.log(2, e.n, e.k, e.copy(), e.copy().n);
  const c = e.n;
  e.n = c;
  console.log(3, e.n);
  e.n = e.n + 1;
  console.log(4, e.n, e);
  e.n = look("q");
  console.log(5, e.n, e);
  e.n++;
  console.log(6, e.n);
  e.n = -look("q");
  console.log(7, e.n);
  e.n = look("a");
  console.log(8, e.n, e.n > 1);
}
console.log(9, new G(4).n, new G(4), JSON.stringify(es), Object.keys(es[0]), Object.values(es[1]), { ...es[2] });
const d: Record<string, number> = { a: 0.5 };
const e2 = new E(d.a);
e2.n = d.b;
console.log(10, e2.n, e2, JSON.stringify(e2), [e2.n, e2.k].map(String));
e2.k = d.c;
console.log(11, e2, `${e2.k}`, e2.k ?? "none", e2.k || 5, Math.max(e2.k, 1));
let s = 0;
for (let i = 0; i < 2000; i++) {
  const q = i % 3 === 0 ? d.a : d.nope;
  const e = new E(q);
  if (e.n === undefined)
    s++;
  else
    s += e.n;
}
console.log(12, s);
function total(xs: E[]): number { let t = 0; for (const x of xs) {
  if (x.n !== undefined)
    t += x.n;
} return t; }
console.log(13, total(es), total([e2]));
