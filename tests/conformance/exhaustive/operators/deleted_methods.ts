// A method, a getter or an accessor deleted from a prototype or a class, by name, by key, in a helper, through Reflect.
// (tests/open_cases/deleted_super.ts: `super.m()` in a class declared in a function.)
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name); } };
const key = (k: string): string => k;
function strip(o: any, k: string): void { delete o[k]; }
t("method in a helper", () => { class P { m(): number { return 1; } } const p = new P(); strip(P.prototype, "m"); return p.m(); });
t("method by key", () => { class P { m(): number { return 1; } } const p = new P(); delete (P.prototype as any)[key("m")]; return p.m(); });
t("method by reflect", () => { class P { m(): number { return 1; } } const p = new P(); return [Reflect.deleteProperty(P.prototype, "m"), typeof p.m]; });
t("method by reflect key", () => { class P { m(): number { return 1; } } const p = new P(); return [Reflect.deleteProperty(P.prototype, key("m")), typeof p.m]; });
t("through an alias", () => { class P { m(): number { return 1; } } const q: any = P.prototype; const p = new P(); delete q.m; return typeof p.m; });
t("the parent's stays", () => { class B { m(): number { return 1; } } class P extends B { m(): number { return 2; } } const p = new P(); const was = p.m(); delete (P.prototype as any).m; return [was, p.m()]; });
class B2 { m(): number { return 1; } } class P2 extends B2 { m(): number { return super.m() + 1; } }
t("super at the top", () => { const p = new P2(); delete (B2.prototype as any).m; return p.m(); });
class B3 { m(): number { return 1; } } class P3 extends B3 { m(): number { return super.m() + 1; } }
t("super by reflect", () => { const p = new P3(); Reflect.deleteProperty(B3.prototype, "m"); return p.m(); });
t("setter", () => { class P { k = 0; set s(v: number) { this.k = v; } } const p = new P(); delete (P.prototype as any).s; p.s = 4; return [p.k, Object.keys(p).join()]; });
t("static by key", () => { class P { static m(): number { return 1; } } delete (P as any)[key("m")]; return P.m(); });
t("static in a helper", () => { class P { static m(): number { return 1; } } strip(P, "m"); return P.m(); });
t("static getter", () => { class P { static get m(): number { return 1; } } delete (P as any).m; return [P.m, typeof P.m]; });
t("instance keeps the method", () => { class P { m(): number { return 1; } } const p = new P(); return [delete (p as any).m, p.m()]; });
t("a mock taken back", () => { class P { m(): number { return 1; } } const p = new P(); (p as any).m = () => 9; const was = p.m(); delete (p as any).m; return [was, p.m()]; });
t("toString", () => { class P { toString(): string { return "P!"; } } const p = new P(); const was = `${p}`; delete (P.prototype as any).toString; return [was, `${p}`]; });
t("iterator", () => { class P { *[Symbol.iterator](): Generator<number> { yield 1; } } const p = new P(); const was = [...p].length; delete (P.prototype as any)[Symbol.iterator]; return [was, [...p].length]; });
t("private stays", () => { class P { #n = 3; n = 1; get(): number { return this.#n; } } const p = new P(); strip(p, "#n"); strip(p, "n"); return [p.get(), p.n]; });
t("through destructured calls", () => { class P { m(): number { return 1; } } const ps = [new P(), new P()]; delete (P.prototype as any).m; return ps.map((p) => typeof p.m).join(); });
t("interface", () => { interface I { m(): number } class P implements I { m(): number { return 1; } } class Q implements I { m(): number { return 2; } } const is: I[] = [new P(), new Q()]; delete (Q.prototype as any).m; return [is[0].m(), typeof is[1].m]; });
t("number behind an interface", () => { interface I { n: number } class P implements I { n = 1; } const i: I = new P(); delete (i as any).n; return [i.n, typeof i.n]; });
t("a record's alias", () => { const o = { n: 1 }; const r: Record<string, number> = o; delete r[key("n")]; return [o.n, typeof o.n]; });
t("boolean", () => { const o = { b: true, s: "x", a: [1] }; strip(o, "b"); strip(o, "s"); strip(o, "a"); return [o.b, o.s, o.a, o.b ? 1 : 2]; });
t("boolean field", () => { class P { b = true; s = "x"; a = [1]; } const o = new P(); strip(o, "b"); strip(o, "s"); strip(o, "a"); return [o.b, o.s, o.a, o.b === undefined]; });
export {};
