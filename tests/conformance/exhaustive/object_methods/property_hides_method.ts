// An own property hides the prototype's method of its name whatever it holds: the call is a TypeError.
const says = (name: string, f: () => unknown): void => { try { console.log(name, f()); } catch (e) { console.log(name, e instanceof TypeError); } };
class A { m(): string { return "m"; } n(): string { return "n"; } }
const a: any = new A(); a.m = null; says("null", () => a.m()); says("other", () => a.n());
const u: any = new A(); u.m = undefined; says("undefined", () => u.m()); delete u.m; says("deleted", () => u.m());
const w: any = new A(); w.m = () => "own"; says("own", () => w.m());
const j: any = JSON.parse('{"isPrototypeOf":2,"toString":null}'); says("json isPrototypeOf", () => j.isPrototypeOf({}));
 says("json toString", () => j.toString()); says("json valueOf", () => j.valueOf() === j);
class F { toString: any = 7; } says("field toString", () => (new F() as any).toString());
class G extends A { m: any = 5; } says("field over method", () => (new G() as any).m()); says("field over method typed", () => (new G()).m());
const o: any = { toString: 1, m: "s" }; says("literal", () => o.toString()); says("literal m", () => o.m());
const p: any = Object.create({ m: 3 }); says("prototype", () => p.m());
for (const x of [new A(), a, w, new A(), a] as any[]) says("site", () => x.m());
function call(x: any): string { return x.m(); } for (const x of [new A(), new A(), a, new A()]) says("one site", () => call(x));
says("spread", () => a.m(...[])); says("optional", () => a.m?.()); says("indexed", () => a["m"]());
