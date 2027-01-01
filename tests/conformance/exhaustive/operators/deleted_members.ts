// What `delete` takes away is gone for every reader: a number, a boolean and a text of an object, an instance and a class.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message.replace(/^\w+\./, "")); } };
const key = ["n"][0];
class A { n = 5; m: number; constructor(m: number) { this.m = m; } } class S { static n = 5; static m = 1.5; static b = true; static s = "s"; }
t("literal", () => { const o = { n: 1, k: 2 }; delete (o as any).n; return [o.n, typeof o.n, o.k]; });
t("literal computed", () => { const o = { n: 1, k: 2 }; delete (o as any)[key]; return [o.n, typeof o.n, o.k]; });
t("literal reflect", () => { const o = { n: 1, k: 2 }; Reflect.deleteProperty(o, "n"); return [o.n, typeof o.n, o.k]; });
t("class", () => { const o = new A(3); delete (o as any).n; delete (o as any).m; return [o.n, typeof o.n, o.m, typeof o.m]; });
t("class computed", () => { const o = new A(3); delete (o as any)[key]; return [o.n, typeof o.n, o.m]; });
t("static", () => { delete (S as any).n; return [S.n, typeof S.n, S.n === undefined]; });
t("static computed", () => { delete (S as any)[["m"][0]]; return [S.m, typeof S.m]; });
t("static reflect", () => { Reflect.deleteProperty(S, "b"); Reflect.deleteProperty(S, "s"); return [S.b, typeof S.b, S.s, typeof S.s]; });
t("static add", () => S.n + 1);
t("optional", () => { const o: { n?: number } = { n: 1 }; delete o.n; return [o.n, typeof o.n, (o.n ?? 7) + 1]; });
t("record", () => { const o: Record<string, number> = { a: 1, b: 2 }; delete o.a; return [o.a, typeof o.a, o.b]; });
t("array element", () => { const o = [1, 2, 3]; delete (o as any)[1]; return [o[1], typeof o[1], o.length]; });
t("static inherited", () => { class P { static q = 1; } class R extends P { static q = 2; } delete (R as any).q; return [R.q, P.q]; });
t("static inherited gone", () => { class P { static q = 1; } class R extends P { } delete (P as any).q; return [R.q, P.q]; });
t("static in function", () => { class P { static q = 1; static r = 2; static go(): any { delete (this as any).q; return [this.q, this.r]; } } return P.go(); });
t("prototype method", () => { class P { m(): number { return 1; } } const p = new P(); delete (P.prototype as any).m; return [typeof p.m]; });
t("prototype method call", () => { class P { m(): number { return 1; } } const p = new P(); delete (P.prototype as any).m; return p.m(); });
t("prototype getter", () => { class P { get g(): number { return 1; } } const p = new P(); delete (P.prototype as any).g; return [p.g, typeof p.g]; });
t("static method", () => { class P { static m(): number { return 1; } } delete (P as any).m; return P.m(); });
t("namespace enum", () => { enum E { A = 1, B = 2 } delete (E as any).A; return [E.B, Object.keys(E).length]; });
export {};
