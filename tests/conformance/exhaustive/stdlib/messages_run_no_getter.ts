// An error's message names the value it is about, and runs no getter of it for that: what the getters were asked is logged.
const log: string[] = [];
const spy = (o: any, k: PropertyKey, v: any): any => Object.defineProperty(o, k, { get() { log.push(String(k)); return v; }, configurable: true, enumerable: false });
const t = (n: string, f: () => unknown): void => { log.length = 0; let m = ""; try { m = String(f()); } catch (e) { m = (e as Error).name + ": " + (e as Error).message; } console.log(n, m ? m.split(":")[0] : "", log.join()); };
class C { a = 1; }
for (const k of ["constructor", "toString", "name", "message", "valueOf", Symbol.toStringTag] as any[]) {
  const mk = (): any => spy({ a: 1 }, k, k === "constructor" ? C : "sp"), fr = (): any => Object.freeze(mk()), ar = (): any => spy([1], k, "ar"), fn = (): any => spy(function q() {}, k, "fn"), er = (): any => spy(new Error("boom"), k, "er"), ci = (): any => spy(new C(), k, "ci");
  const n = String(k);
  for (const [w, m] of [["obj", mk], ["arr", ar], ["fn", fn], ["err", er], ["inst", ci]] as [string, () => any][]) {
    t(n + " frozen " + w, () => { Object.freeze(m()).a = 2; }); t(n + " add " + w, () => { Object.preventExtensions(m()).zz = 2; });
    t(n + " call " + w, () => { const o = m(); return o.nope(); }); t(n + " map " + w, () => Map.prototype.get.call(m(), 1)); t(n + " iter " + w, () => { const [x] = w === "arr" ? { x: m() } as any : m(); return x; });
    t(n + " delete " + w, () => { const o = Object.freeze(m()); delete o.a; }); t(n + " redefine " + w, () => Object.defineProperty(Object.freeze(m()), "a", { value: 5 }));
    t(n + " proto " + w, () => Object.setPrototypeOf(Object.preventExtensions(m()), {})); t(n + " getter-only " + w, () => { const o = m(); spy(o, "ro", 1); o.ro = 3; });
    t(n + " new " + w, () => w === "fn" ? 0 : new (m())()); t(n + " instanceof " + w, () => w === "fn" ? 0 : ({} as any) instanceof m()); t(n + " in " + w, () => (5 as any) in m()); t(n + " reduce " + w, () => [].reduce(m()));
    t(n + " cb " + w, () => w === "fn" ? 0 : [1].map(m())); t(n + " sym " + w, () => Symbol.keyFor(m())); t(n + " promise " + w, () => Promise.prototype.then.call(m(), 1 as any)); t(n + " weak " + w, () => new WeakMap(m()));
  }
}
export {};
