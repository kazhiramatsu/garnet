// A static method that writes through `this` writes to the class it was called on; mixins, classes below built-in ones.
class B { static n = 0; static inc(): number { this.n++; return this.n; } static reg(k: string): void { (this as any)[k] = 1; (this as any).last = k; } }
class C extends B {} class D extends C { static d = 1; } class F extends D {}
C.inc(); C.inc(); B.inc(); console.log(B.n, C.n, D.n, F.n, Object.keys(C).join(), Object.keys(B).join());
D.inc(); console.log(B.n, C.n, D.n, F.n); F.inc(); console.log(F.n, D.n, Object.keys(F).join());
C.reg("q"); console.log((B as any).q, (C as any).q, (D as any).q, (F as any).last, Object.keys(C).join());
class E1 extends Error {} class E2 extends E1 {} (E1 as any).tag = "t"; console.log((E2 as any).tag, typeof (E1 as any).captureStackTrace, typeof (E2 as any).captureStackTrace, Object.getPrototypeOf(E1) === Error);
class A1 extends Array<number> {} console.log(typeof (A1 as any).from, typeof (A1 as any).isArray, "of" in A1);
class M1 extends Map<string, number> {} console.log(typeof (M1 as any).groupBy, Object.getPrototypeOf(M1) === Map);
const f = (): any => { class L { static z = 1; } class L2 extends L {} (L as any).w = 2; return L2; }; const g = f(); console.log(g.z, g.w, f().w);
for (const k in D) console.log("in", k); for (const k in F) console.log("inF", k);
const mk = <T extends new (...a: any[]) => object>(X: T) => class extends X { static mixed = 1; }; const X1: any = mk(C); console.log(X1.n, X1.mixed, X1.q, typeof X1.inc, X1.inc(), X1.n, C.n);
export {};
