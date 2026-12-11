// A parameter is an integer where every call the compiler sees gives it one (docs/param_facts_design.md).
// Each function here is called directly with integers only, and with a fraction by a call that is not a
// direct one: through a value, by name on a receiver of another type, by a computed key. The fraction
// arrives whole.
function work(x: number, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) { s += (x | 0) + x; if (s > 1e9) s = 0; }
  return s;
}
function work2(x: number, n: number): number {
  let s = 1;
  for (let i = 0; i < n; i++) { s += (x | 0) * 2 + x; }
  return s;
}
function work3(x: number, n: number): number {
  let s = 2;
  for (let i = 0; i < n; i++) { s += (x | 0) - x; }
  return s;
}
function work4(x: number, n: number): number {
  let s = 3;
  for (let i = 0; i < n; i++) { s += x - (x | 0); }
  return s;
}
function work5(x: number, n: number): number {
  let s = 4;
  for (let i = 0; i < n; i++) { s += (x | 0) + x * 2; }
  return s;
}
function work6(x: number, n: number): number {
  let s = 5;
  for (let i = 0; i < n; i++) { s += x + x; }
  return s + (x | 0);
}

// a function value handed to a builtin, stored, awaited, yielded
function throughValues(): void {
  console.log(work(3, 4), work(7, 2));
  console.log([1, 3.5, 2.25].map(work).join(","));
  console.log(work2(3, 4), [0.5, 1.5].reduce(work2, 0.25));
  const table: ((x: number, n: number) => number)[] = [];
  table[0] = work3;
  console.log(work3(4, 2), table[0](0.5, 4));
  const m = new Map<string, (x: number, n: number) => number>();
  m.set("w", work4);
  console.log(work4(4, 2), m.get("w")!(2.5, 2));
  console.log(work5(1, 1), Reflect.apply(work5, undefined, [2.5, 3]), work5.call(undefined, 4.5, 2), work5.apply(undefined, [5.5, 2]));
  function* gen() { yield work6; }
  for (const f of gen()) console.log(work6(2, 2), f(2.5, 2));
}

// a method called by name on a receiver that is an interface, a union, `any`
interface Shape { area(scale: number, n: number): number }
class Sq implements Shape {
  constructor(public side: number) {}
  area(scale: number, n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += (scale | 0) + scale; } return s * this.side; }
}
class Circ implements Shape {
  constructor(public r: number) {}
  area(scale: number, n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += scale * 3; } return s * this.r; }
}
function total(shapes: Shape[], scale: number): number { let t = 0; for (const s of shapes) t += s.area(scale, 2); return t; }
function byName(): void {
  const q = new Sq(2);
  console.log(q.area(3, 2), q.area(5, 1));
  console.log(total([q, new Circ(1)], 1.5));
  const u: Sq | Circ = q.side > 1 ? q : new Circ(2);
  console.log(u.area(2.5, 1));
  const y: any = q;
  console.log(y.area(0.5, 2));
}

// a method read as a value, a setter stored through `any`, a method reached by a computed key
class K {
  v = 1;
  m(x: number, n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += (x | 0) + x; } return s + this.v; }
  p(x: number, n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += (x | 0) + x * 3; } return s + this.v; }
  get g(): number { return this.v; }
  set g(x: number) { this.v = (x | 0) + x; }
  static sm(x: number, n: number): number { let s = 0; for (let i = 0; i < n; i++) { s += (x | 0) + x; } return s; }
}
interface HasM { m(x: number, n: number): number }
function asValues(): void {
  const a = new K();
  console.log(a.m(2, 2), a.m(3, 1), K.sm(1, 2), K.sm(2, 2));
  const g1 = a.m;
  const i: HasM = a; const g2 = i.m;
  const y: any = a; const g3 = y.m;
  const g4 = K.sm;
  console.log(g1.call(a, 1.5, 2), g2.call(a, 2.5, 1), g3.call(a, 0.5, 2), g4(1.5, 1));
  const { m } = a;
  console.log(m.call(a, 3.5, 1));
  a.g = 3; console.log(a.v);
  y.g = 1.5; console.log(a.v);
}
function byKey(): void {
  const a = new K();
  console.log(a.p(2, 2), a.p(3, 1));
  const key = ["p"][0];
  // an integer outside what the direct calls give, a fraction, no argument for the count
  console.log((a as any)[key](40, 1), (a as any)[key](2.5, 1), (a as any)[key](-0, 1), (a as any)[key](7));
}

// a constructor entered through `.constructor`, and one that passes its arguments on
class V {
  s: number;
  constructor(x: number, n: number) { let s = 0; for (let i = 0; i < n; i++) { s += (x | 0) + x; } this.s = s; }
}
class W extends V {}
function constructors(): void {
  const a = new V(3, 2), b = new V(5, 1);
  const c = new (a.constructor as any)(2.5, 2);
  const d = new W(1.5, 2);
  console.log(a.s, b.s, c.s, d.s);
}

// a function value read in a loop before the statement that stores it
function lateValue(): void {
  let f: ((x: number, n: number) => number) | undefined;
  const late = (x: number, n: number): number => { let s = 0; for (let i = 0; i < n; i++) { s += (x | 0) + x; } return s; };
  console.log(late(2, 2));
  for (let i = 0; i < 2; i++) { if (f) console.log(f(1.5, 2)); f = late; }
}

throughValues();
byName();
asValues();
byKey();
constructors();
lateValue();
