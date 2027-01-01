// @oracle esnext
// Object.freeze closes an object's properties, not its private elements; and what an access to a private element of another object says.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
class C { #n = 0; #s = "a"; pub = 1; constructor() { Object.freeze(this); } inc(): number { this.#n++; this.#s += "b"; return this.#n; } get s(): string { return this.#s; } setPub(): void { this.pub = 2; } }
const c = new C(); console.log(c.inc(), c.inc(), c.s); try { c.setPub(); } catch (e) { console.log((e as Error).message); }
class S { static #n = 0; static inc(): number { return ++S.#n; } } Object.freeze(S); console.log(S.inc(), S.inc());
class D { #a: number[] = []; #m = new Map<string, number>(); #u: unknown; constructor() { Object.freeze(this); this.#u = 1; } add(x: number): number { this.#a = [...this.#a, x]; this.#m.set("k" + x, x); this.#u = this.#a; return this.#a.length + this.#m.size; } get u(): unknown { return this.#u; } }
const d = new D(); console.log(d.add(1), d.add(2), d.u); const any: any = d; try { any.zz = 1; } catch (e) { console.log((e as Error).message); } console.log(Object.isFrozen(d), Object.keys(d).length);
function mk(i: number): any { return class { #v = i; bump(): number { return (this.#v += i); } }; } const K = mk(3), k = Object.freeze(new K()); console.log(k.bump(), k.bump());
const sealed = Object.seal(new D()); console.log(sealed.add(5));
class P { #x = 1; static has(o: object): boolean { return #x in o; } static read(o: any): unknown { return (o as P).#x; } static write(o: any, v: number): void { (o as P).#x = v; } get v(): number { return this.#x; } set(v: number): void { this.#x = v; } #m(): number { return this.#x + 1; } static call(o: any): number { return (o as P).#m(); } }
t("frozen", () => { const p = new P(); Object.freeze(p); p.set(5); return p.v; });
t("read other", () => P.read({})); t("write other", () => P.write({}, 1)); t("call other", () => P.call({})); t("has", () => [P.has(new P()), P.has({})].join());
t("read null", () => P.read(null)); t("write undefined", () => P.write(undefined, 1)); t("call number", () => P.call(1));
class EarlyM { a = this.#m(); #m(): number { return 7; } } t("early method", () => new EarlyM().a);
export {};
