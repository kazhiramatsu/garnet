// A member that the class declares as a method or an accessor and the program replaces: on the instance (a mock, a spy,
// `this.h = this.h.bind(this)`), through an interface, `any`, `Object.assign` or `Object.defineProperty`, on the
// prototype, on the class itself. The call of the declared method was resolved when the program was compiled and ran the
// declared one (silently; the `bind` case stopped with a TypeError). Session 382.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
class W { n = 2; constructor(wrap: boolean) { if (wrap) this.y = ((old) => () => "wrapped " + old.call(this))(this.y); } y(): string { return "y" + this.n; } via(): string { return this.y(); } }
t("this write", () => [new W(true).y(), new W(true).via(), new W(false).via()].join());
class Bd { n = 3; constructor() { this.h = this.h.bind(this); } h(): number { return this.n; } } t("bind", () => { const b = new Bd(); const f = b.h; return [f(), b.h()].join(); });
interface Svc { fetch(): string; num(): number; go(): string; } class Impl implements Svc { fetch(): string { return "real"; } num(): number { return 1; } go(): string { return this.fetch() + this.num(); } sum(): number { return this.num() + 1; } }
t("interface write", () => { const s: Svc = new Impl(); s.fetch = () => "mock"; s.num = () => 7; return [s.go(), s.fetch(), (s as Impl).sum()].join(); });
class A2 { f(): string { return "a"; } num(): number { return 1; } go(): string { return this.f() + (this.num() + 1); } } class B2 extends A2 { f(): string { return "b"; } }
t("any write", () => { const a: any = new A2(), b: any = new B2(); a.f = () => "mock"; b.num = () => "str"; return [a.go(), b.go(), new A2().go(), new B2().go()].join(); });
class C2 { m(): number { return 1; } k(): string { return "k"; } go(): string { return this.k() + this.m(); } half(): number { return this.m() * 2; } }
t("assign", () => { const c: any = new C2(); Object.assign(c, { m: () => 5 }); return [c.go(), c.half()].join(); }); t("define", () => { const c: unknown = new C2(); Object.defineProperty(c, "k", { value: () => "d" }); return (c as C2).go(); });
class G { get v(): number { return 1; } w(): number { return this.v + 1; } } t("getter", () => { const g: any = new G(); Object.defineProperty(g, "v", { value: 9 }); return g.w(); });
class Sp { m(): string { return "m"; } go(): string { return this.m(); } } t("spy", () => { const o: any = new Sp(); const calls: number[] = []; const spy = (obj: any, key: string): void => { const old = obj[key]; obj[key] = function (...a: unknown[]) { calls.push(1); return "spy " + old.apply(this, a); }; }; spy(o, "m"); return [o.go(), calls.length].join(); });
t("spy proto", () => { const p: any = Sp.prototype; const old = p.m; p.m = () => "proto"; const r = new Sp().go(); p.m = old; return [r, new Sp().go()].join(); });
class St { static s(): string { return "s"; } static go(): string { return St.s() + this.s(); } } t("static", () => { const old = St.s; (St as any).s = () => "mock"; const r = St.go(); (St as any).s = old; return [r, St.go()].join(); });
const mod = { a(): string { return "a"; }, go(): string { return this.a() + mod.a(); } }; t("literal", () => { (mod as any).a = () => "mock"; return mod.go(); });
function spyOn<T extends object, K extends keyof T>(o: T, k: K, f: T[K]): void { o[k] = f; } class Gen { m(): number { return 1; } go(): number { return this.m() + 1; } } t("generic spy", () => { const g = new Gen(); spyOn(g, "m", () => 41); return [g.go(), g.m()].join(); });
class Be { n = 3; constructor() { this.h = this.h.bind(this); } h(): number { return this.n; } go(): number { return this.h(); } } const be = new Be(); const fe = be.h; console.log(fe(), be.h(), be.go());
const o: any = new Be(); o.zz = 1; console.log(Object.keys(o).join());
function w(c: Be): number { return c.h(); } console.log(w(be), w(o));
export {};
