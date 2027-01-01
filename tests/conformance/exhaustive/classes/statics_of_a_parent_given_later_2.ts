// The same where the class itself has no statics, and in the statics of a class made later.
class P0 { x = 1; } class P1 extends P0 {} class P2 extends P1 { static q = 1; }
Object.defineProperty(P0, "zz", { value: 1 }); (P0 as any).yy = 2; Object.assign(P0, { ww: 3 });
console.log((P1 as any).zz, (P1 as any).yy, (P1 as any).ww, (P2 as any).zz, (P2 as any).yy, (P2 as any).ww);
console.log(Object.getPrototypeOf(P1) === P0, Object.getPrototypeOf(P2) === P1, Object.getPrototypeOf(P0) === Function.prototype, "zz" in P1, "yy" in P2);
const k = (x: any, n: string): any => x[n]; console.log(k(P1, "zz"), k(P1, "yy"), k(P2, "yy"), k(P2, "q"));
const any1: any = P1; console.log(any1.zz, any1.yy, any1["ww"]); any1.own = 5; console.log((P2 as any).own, (P0 as any).own, Object.keys(P1).join(), Object.keys(P0).join());
(P0 as any).call = "own call"; console.log((P1 as any).call, (P2 as any).call, "call" in P2); class P3 extends P2 { static r = (this as any).yy; static t = (this as any).q; } console.log(P3.r, P3.t, Object.getPrototypeOf(P3) === P2);
(P0 as any).make = function (this: any) { return new this(); }; console.log((P1 as any).make() instanceof P1, (P2 as any).make() instanceof P2, (P3 as any).make().x);
export {};
