// Static properties that a parent class is given while the program runs (an assignment, Object.assign, defineProperty): seen
// through every class below it, by name and by key, and hidden by what the class has itself.
class A { x = 1; } class D { static z = 1; } class E {}
const sy = Symbol("q");
Object.defineProperty(A, sy, { value: 5 }); Object.defineProperty(A, "foo", { value: 6 });
console.log((A as any)[sy], (A as any).foo, Object.getOwnPropertySymbols(A).length);
Object.defineProperty(D, sy, { value: 5 }); console.log((D as any)[sy], (D as any).z);
Object.defineProperty(E, Symbol.hasInstance, { value: () => true }); const e: any = E; console.log(e[Symbol.hasInstance](1), (1 as any) instanceof e, Object.getOwnPropertySymbols(E).length, e[Symbol.hasInstance] === Function.prototype[Symbol.hasInstance]);
class H {} const h: any = H; Object.defineProperty(h, Symbol.hasInstance, { value: () => true }); console.log(h[Symbol.hasInstance](1), (1 as any) instanceof h, (1 as any) instanceof H);
class M { static s = 1; } class N extends M {} class P0 {} class P1 extends P0 {}
for (const K of [M, N, P0, P1] as any[]) { console.log(typeof K.call, typeof K.apply, K.call === Function.prototype.call, typeof K.toString, K[Symbol.hasInstance] === Function.prototype[Symbol.hasInstance], K.name, K.length); }
Object.defineProperty(M, "call", { value: "mc" }); Object.defineProperty(P0, "call", { value: "pc" }); Object.defineProperty(P0, "bind", { get() { return this === P0 ? "own" : this === P1 ? "sub" : "?"; } });
for (const K of [M, N, P0, P1] as any[]) console.log(K.call, typeof K.apply, typeof K.bind === "string" ? K.bind : "fn", "call" in K, Object.keys(K).join());
(Function.prototype as any).extra = 3; console.log((M as any).extra, (N as any).extra, (P1 as any).extra); delete (Function.prototype as any).extra;
export {};
