// every way to use an object through the type of a class that it is no instance of: fields, accessors, methods, generators
class P { id: number = 0; }
class A extends P { k: number = 1; items: number[] = [1]; set w(v: number) { this.k = v; } get w(): number { return this.k; } add(n: number): number { this.k += n; return this.k; } self(): A { return this; } opt(n = 2, ...r: number[]): number { return n + r.length; } static of(): A { return new A(); } }
class B extends P { k: string = "b"; w: number = 9; add(n: number): number { return n * 2; } self(): B { return this; } opt(n = 5, ...r: number[]): number { return n * 10 + r.length; } }
class D extends A { add(n: number): number { return super.add(n) + 100; } }
const as: A[] = [new A(), new D()]; (as as P[]).push(new B());
for (const a of as) { a.w = 4; console.log(a.w, a.k, a.add(3), a.k, a.self() === a, a.opt(), a.opt(1, 2, 3)); }
function each(a: A): string { let s = ""; for (let i = 0; i < 3; i++) { a.k++; s += a.k + ","; } return s; }
for (const a of as) console.log(each(a));
function pass(a: A, f: (x: A) => unknown): unknown { return f(a); }
for (const a of as) console.log(pass(a, (x) => x.add(1)), pass(a, (x) => x.items?.length), pass(a, ({ k }) => k));
const o = { id: 1, k: 2, items: [3], w: 5, add: (n: number) => n, self() { return this as unknown as A; }, opt: () => 7 } as unknown as A; console.log(each(o), o.add(4), o.opt(3), o.w);
class Q<T> { v: T; constructor(v: T) { this.v = v; } map<U>(f: (t: T) => U): Q<U> { return new Q(f(this.v)); } }
const qs: Q<number>[] = [new Q(1), new Q<any>("s"), new Q(2).map((x) => x + 0.5)]; for (const q of qs) console.log(q.v, q.v + 1, q.map((x) => x + 1).v);
abstract class Sh { abstract area(): number; twice(): number { return this.area() * 2; } } class Sq extends Sh { constructor(public s: number) { super(); } area(): number { return this.s * this.s; } } class Ci extends Sh { area(): number { return 3; } }
const sh: Sq[] = [new Sq(2), new Ci() as unknown as Sq]; for (const s of sh) console.log(s.area(), s.twice(), s.s);
async function later(a: A): Promise<number> { await 0; return a.add(1); } Promise.all(as.map(later)).then((r) => console.log(r));
function* gen(a: A): Generator<number> { yield a.k; yield a.add(1); } for (const a of as) console.log([...gen(a)]);
export {};
