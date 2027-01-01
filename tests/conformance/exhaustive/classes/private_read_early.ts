// @oracle esnext
// A private field that is read, written or looked for before its initializer ran: by way of a method, a getter, a callback, or the
// parent's constructor.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
class E { a = this.get(); #y = 2; get(): number { return this.#y; } } t("own initializer", () => new E().a);
class B { constructor() { this.init(); } init(): void {} } class D extends B { #s = "x"; init(): void { console.log(this.#s); } } t("from the parent's constructor", () => new D() instanceof D);
class G { a = this.#m(); #v = 1; #m(): number { return this.#v; } } t("through a private method", () => new G().a);
class I { a = #v in this; #v = 1; } t("in before", () => new I().a);
class A2 { #x = 1; a = this.#x; } t("after", () => new A2().a);
class N { #o?: string; get(): string { return String(this.#o); } } t("no initializer", () => new N().get());
class H { onUp = (): void => { this.#n++; }; both = { f: () => this.#n }; #n = 0; } t("handlers", () => { const h = new H(); h.onUp(); h.onUp(); return h.both.f(); });
class K { all = [1, 2].map(() => this.#n); #n = 0; } t("a callback at once", () => new K().all.join());
class L { now = (() => this.#n)(); #n = 0; } t("called at once", () => new L().now);
class M { get g(): number { return this.#n; } v = this.g; #n = 4; } t("through a getter", () => new M().v);
class N1 { step(d: number): number { return d === 0 ? this.#n : this.step(d - 1); } v = this.step(2); #n = 4; } t("recursion", () => new N1().v);
class O1 { look(on: boolean): number { return on ? this.#n : -1; } v = this.look(false); #n = 4; w = this.look(true); } t("behind a condition", () => { const o = new O1(); return [o.v, o.w].join(); });
class P1 { v = this.name(); name(): string { return "p"; } } class P2 extends P1 { #n = "n"; name(): string { return this.#n; } } class P3 extends P2 { z = 1; } t("a parent's initializer", () => new P3().v);
class Q1 { constructor() { this.set("a"); } set(_: string): void {} } class Q2 extends Q1 { #n = "n"; set(s: string): void { this.#n = s; } get(): string { return this.#n; } } t("a write", () => new Q2().get());
class R1 { constructor() { this.init(); } init(): void {} } class R2 extends R1 { #n = "n"; k = 0; init(): void { this.k = 5; } get(): string { return this.#n + this.k; } } t("no private in it", () => new R2().get());
