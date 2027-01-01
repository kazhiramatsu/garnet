// super() where the parent is no constructor (extends null, a prototype replaced), and Error.prototype.toString on a
// receiver that is no object.
const e = (f: () => unknown) => { try { return String(f()); } catch (x: any) { return `${x.name}: ${x.message}`; } };
function named() {} const arrow = () => 1; const am = { m() {} }.m;
const mk = (p: any) => class Kid extends (Object as any) { constructor() { super(); } };
const A: any = class A extends (null as any) { constructor() { super(); } };
console.log(e(() => new A()));
for (const p of [arrow, am, Math.max, null, {}] as any[]) { const K: any = mk(0); Object.setPrototypeOf(K, p); console.log(e(() => new K())); }
console.log(e(() => new (class extends (null as any) { constructor() { super(); } } as any)()));
const P: any = Error.prototype; for (const v of [1, "s", null, undefined, true, Symbol("q"), 3n, {}, { name: "N", message: "M" }, [], () => 1, named, new TypeError("t")]) console.log(e(() => P.toString.call(v)));
console.log(e(() => String(new RangeError("x"))), e(() => `${Object.create(Error.prototype)}`));
export {};
