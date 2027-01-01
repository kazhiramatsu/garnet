// A static method that the program replaces is the one that every later call finds: `St.s()`, `this.s()`, a subclass's.
// A static field that it writes leaves the class what it is. Session 382.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
class St { static n = 1; static s(): string { return "s"; } static num(): number { return 1; } static go(): string { return St.s() + this.s() + (this.num() + 1) + (St.num() + 1); } inst(): string { return St.s() + (this.constructor as typeof St).s(); } } class St2 extends St { static viaSuper(): string { return super.s() + St2.s() + this.s(); } }
t("static", () => { const old = St.s; (St as any).s = () => "mock"; const r = [St.go(), St2.go(), new St().inst(), St2.viaSuper()]; (St as any).s = old; return [...r, St.go()].join(); });
t("static typed", () => { const old = St.s; St.s = () => "typed"; const r = [St.go(), new St().inst(), St2.s()]; St.s = old; return [...r, St.go()].join(); });
t("static sub", () => { (St2 as any).s = () => "sub"; const r = [St.go(), St2.go(), St2.viaSuper()]; delete (St2 as any).s; return [...r, St2.go()].join(); });
t("static alias", () => { const c: any = St, old = St.num; c.num = () => "N"; const r = St.go(); c.num = old; return r; });
t("static field fn", () => { (St as any).n = "x"; const r = St.n; St.n = 1; return r; });
t("static assign", () => { const old = St.s; Object.assign(St, { s: () => "as" }); const r = St.go(); St.s = old; return r; }); t("static define", () => { const old = St.s; Object.defineProperty(St, "s", { value: () => "df", configurable: true, writable: true }); const r = St.go(); St.s = old; return r; });
const ns = { helper(): string { return "h"; }, run(): string { return ns.helper() + this.helper(); } }; t("object", () => { const old = ns.helper; ns.helper = () => "mock"; const r = ns.run(); ns.helper = old; return r + ns.run(); });
class Q { static count = 0; static inst: Q | undefined; v = 1; constructor() { Q.count++; Q.count = Q.count + 1; } static get(): Q { Q.inst = new Q(); return Q.inst; } m(): number { return this.v; } }
console.log(Q.get().m(), Q.count);
export {};
