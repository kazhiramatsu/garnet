// @oracle esnext
// Number fields under private names: an unboxed slot each, as a public field is, and still undefined before its first value,
// a text or null that came by way of `any`, a destructuring, a static without a value.
class A { #n!: number; #m: number; x = 1; constructor(b: boolean) { if (b) this.#m = 3; else this.#m = NaN; } get n() { return this.#n; } set n(v) { this.#n = v; } sum() { return this.#n + this.#m; } inc() { return ++this.#n; } }
const a = new A(true); console.log(a.n, a.sum(), a.inc(), a.n); a.n = 4; console.log(a.n, a.sum(), a.inc());
class B { #v: number; constructor(x: any) { this.#v = x; } get v() { return this.#v; } set(x: any) { this.#v = x; } plus() { return this.#v + 1; } }
const b = new B("7"); console.log(b.v, typeof b.v, b.plus()); b.set(undefined); console.log(b.v, b.plus()); b.set(null); console.log(b.v, b.plus());
class C { #v: number = 0; #w = 0; swap(a: number[]) { [this.#v, this.#w] = a; return [this.#v, this.#w]; } assign(o: { p: number; q: number }) { ({ p: this.#v, q: this.#w } = o); return `${this.#v},${this.#w}`; } loop() { for (this.#v = 0; this.#v < 3; this.#v++); return this.#v; } of(a: any[]) { const r: any[] = []; for (this.#w of a) r.push(this.#w); return r; } }
const c = new C(); console.log(c.swap([1]), c.swap([5, 6, 7]), c.assign({ p: 2, q: 9 }), c.assign({} as any), c.loop(), c.of([1, "s", undefined]));
const K = { X: 0, Y: 5 } as const; type K = number; class D { #k: K = K.Y; #big = 2147483647; k() { return this.#k; } up() { this.#big++; return this.#big; } set(n: any) { this.#k = n; return this.#k; } }
const d = new D(); console.log(d.k(), d.up(), d.up()); 
class E<T> { #t: T; #n: number; constructor(t: T, n: number) { this.#t = t; this.#n = n; } both() { return [this.#t, this.#n]; } add(o: E<T>) { return this.#n + o.#n; } }
console.log(new E("a", 1).both(), new E(2, 3).both(), new E(1, 0.5).add(new E(2, 0.25)), new E(undefined as any as number, 1).both());
class F { static #c = 0; static next() { return ++F.#c; } static #u: number; static u() { return F.#u; } } console.log(F.next(), F.next(), F.u());
class P { #a = 1.5; get() { return this.#a; } } class Q extends P { #a = 2; both() { return this.get() + this.#a; } } console.log(new Q().both());
class SF { static u: number; static v: number | undefined; static w: number = 1; static get() { return SF.u; } static set(x: number) { SF.u = x; } static sum() { return SF.u + 1; } }
console.log(SF.u, SF.get(), SF.sum(), typeof SF.u, SF.u === undefined, SF.v, Object.keys(SF)); SF.set(3); console.log(SF.u, SF.get());
class SG { static #p: number; static q: number; static p() { return this.#p; } static r() { const k = SG.q; return k; } static t() { return `${SG.#p}/${SG.q}`; } static inc() { return ++SG.#p; } }
console.log(SG.p(), SG.r(), SG.t(), SG.inc()); let se: number = SG.q; console.log(se, [SG.q], { a: SG.q }, JSON.stringify({ a: SG.q }));

let sm!: number; function rm() { return sm; } console.log(rm());
class TF { static length: any; static m() { return 1; } static o: number; static g() { return TF.o; } static [Symbol.iterator]: number; } console.log(TF.g(), TF.length, (TF as any)[Symbol.iterator]);
class TA { static v: number = 1; static get() { return this.v; } } class TB extends TA { static v: number; } console.log(TB.get(), TA.get(), TB.v);
class H { #a: number; #b = 2; constructor(x: any) { if (x) { this.#a = 1; } else this.#a = 0; } static make(x: any) { return new H(x).#a; } static raw(h: H) { const { } = h; return h.#b / h.#a; } } console.log(H.make(1), H.raw(new H(0)));
class J { #i!: number; #j!: number; fill(n: number) { for (let k = 0; k < n; k++) this.#i = k; return this.#i; } peek() { const v = this.#j; return v === undefined ? "none" : v; } bump() { this.#j ??= 10; return this.#j++; } } const j = new J(); console.log(j.fill(0), j.fill(3), j.peek(), j.bump(), j.peek());
export {};
