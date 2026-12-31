// Values that are not there behind a class type (an object literal, another class's instance), in module variables, out of
// methods found by name, and through ToNumber.
let g1!: number;
let g2 = 1;
let g3: number;
function readG(): string { return String([g1, g2, g3][0]) + " " + g2 + " " + String(g3); }
function setG(k: string): void { g2 = m.get(k)!; g3 = 7; }
const m = new Map<string, number>([["a", 1]]);
console.log(1, readG());
setG("a");
console.log(2, readG());
setG("b");
console.log(3, readG());
class A {
  pos: number;
  constructor(p: number) { this.pos = p; }
  at2(k: string): number { return m.get(k)!; }
  len(): number { return 3; }
  get w(): number { return this.at2("q"); }
}
class B extends A {
  len(): number { return this.at2("zz"); }
}
class C {
  pos: number;
  constructor(p: number) { this.pos = p; }
}
const o = { pos: m.get("n")! };
const xs: A[] = [new A(1), new B(2)];
for (const x of xs)
  console.log(4, x.len(), x.pos, x.at2("a"), x.w);
console.log(5, new C(5).pos, o.pos, o);
interface HasPos {
  pos: number;
}
const hs: HasPos[] = [new C(1), new A(2), { pos: 3 }, o];
for (const h of hs) {
  console.log(6, h.pos);
  h.pos = m.get("no")!;
  console.log(7, h.pos, h.pos + 1);
}
console.log(8, hs);
const f = { len: (): number => m.get("z")! };
const ls: {
  len(): number;
}[] = [new A(1), f, new B(1)];
for (const l of ls)
  console.log(9, l.len());
class D {
  a!: number;
  b = 0;
  constructor(c: boolean) { if (c)
    this.a = 1; }
}
const ds: D[] = [];
for (let i = 0; i < 3; i++)
  ds.push(new D(i === 1));
console.log(10, ds.map((d) => d.a), ds.map((d) => d.b));
class E {
  n: number;
  k: number;
  constructor(n: number) { this.n = n; this.k = n + 1; }
}
const es = [new E(m.get("a")!), new E(m.get("b")!)];
for (const e of es) {
  console.log(11, e.n, e.k, e.n === e.k, e.n === m.get("b"), JSON.stringify(e), { ...e }, Object.values(e));
  e.n = e.n + 1;
  console.log(12, e.n, e.n === undefined, e.n !== e.n);
  e.k *= 2;
  e.n++;
  console.log(13, e);
}
{
  const m = new Map<string, number>([["a", 1.5]]);
  function look(k: string): number { return m.get(k)!; }
  class P {
    x: number;
    y: number;
    constructor(x: number, y: number) { this.x = x; this.y = y; }
  }
  class Q {
    x: number;
    y: number;
    constructor(x: number, y: number) { this.x = x; this.y = y; }
  }
  function show(p: P): string { return `${p.x} ${p.y} ${p.x === undefined} ${typeof p.y}`; }
  const v = look("b");
  const lit: P = { x: v, y: 2 };
  const other: P = new Q(3, look("c"));
  console.log(1, show(new P(1, 2)), show(lit), show(other), lit.x, other.y, lit, other);
  const ps: P[] = [new P(1, 2), lit, other];
  for (const p of ps) {
    console.log(2, p.x, p.y, p.x + p.y);
    p.x = look("d");
    console.log(3, p.x, p);
    p.y = 4;
  }
  console.log(4, ps);
  function swap(p: P): P { return new P(p.y, p.x); }
  console.log(5, ps.map(swap), swap(lit).y);
  class R {
    z: number;
    q: number;
    constructor(z: number) { this.z = z; this.q = 0; }
    set(k: string): void { this.q = look(k); }
    get twice(): number { return this.q * 2; }
    get own(): number { return this.q; }
  }
  const r = new R(1);
  console.log(6, r.q, r.twice, r.own);
  r.set("a");
  console.log(7, r.q, r.twice, r.own);
  r.set("n");
  console.log(8, r.q, r.twice, r.own, r);
}
{
  const rec: Record<string, number> = { a: 1 };
  function show(x: number): string { return `${x} ${typeof x}`; }
  function f(p: number): string { if (rec.a) {
    p ||= [rec.x, rec.a][2];
    const v = p--;
    return show(v);
  } return ""; }
  function g(p: number): string { const v = p--; return show(v); }
  function h(p: number): string { const v = +p; return show([v, 1][0]); }
  function k(p: number): string { p ||= rec.x; const v = p++; return show(v); }
  console.log(f(rec.x), "|", g(rec.x), "|", h(rec.x), "|", k(rec.x));
}
