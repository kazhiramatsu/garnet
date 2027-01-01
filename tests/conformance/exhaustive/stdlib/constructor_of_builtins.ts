// `x.constructor` is the constructor, for a RegExp too, and makes another.
{
const v: any = /x/gi; console.log(v.constructor.name, Object.getPrototypeOf(v).constructor.name, new v.constructor("a").test("a"));
const m: any = new Map([[1, 2]]); console.log(m.constructor.name, new m.constructor().size); const d: any = new Date(5); console.log(d.constructor.name, new d.constructor(7).getTime());
const e: any = new TypeError("x"); console.log(e.constructor.name, new e.constructor("y").message); const u: any = new Uint8Array(3); console.log(u.constructor.name, new u.constructor(2).length); const p: any = Promise.resolve(1); console.log(p.constructor.name);
const s: any = new Set([1]); console.log(s.constructor.name, new s.constructor([1, 2]).size); const b: any = new ArrayBuffer(4); console.log(b.constructor.name, new b.constructor(2).byteLength);
const w: any = new WeakMap(); console.log(w.constructor.name); const n: any = 5; console.log(n.constructor.name, n.constructor("7")); const t: any = "s"; console.log(t.constructor.name, t.constructor(7)); const k: any = true; console.log(k.constructor.name); const y: any = Symbol("q"); console.log(y.constructor.name); const g: any = 3n; console.log(g.constructor.name, g.constructor(4));
const f: any = () => 1; console.log(f.constructor.name); const a: any = [1]; console.log(a.constructor.name, new a.constructor(3).length); const o: any = {}; console.log(o.constructor.name);
}
{
const v: any = /x/gi; const c = v.constructor; const R: any = RegExp; const G: any = (globalThis as any).RegExp; const d = v.constructor;
console.log(c === R, c === G, R === G, d === R, d === c, RegExp.prototype.constructor === R);
console.log((globalThis as any).RegExp("a", "g").flags, new (globalThis as any).RegExp("b").source, typeof globalThis.RegExp, (globalThis as any)["Reg" + "Exp"] === R, "RegExp" in globalThis);
}
export {};
