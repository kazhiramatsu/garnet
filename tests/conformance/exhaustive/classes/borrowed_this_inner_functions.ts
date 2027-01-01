// A method called with a `this` of no class of its own (`D.prototype.m.call(x)`): an async function, a generator and a
// function written inside the method call the methods of that `this`. They called D's (silently; only a plain method's own
// calls were right). Session 382.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
// several more places where something is given another meaning at run time
class D { k = "D"; y(): string { return "y" + this.k; } async d(): Promise<string> { return this.y(); } *g(): Generator<string> { yield this.y(); } async *ag(): AsyncGenerator<string> { yield this.y(); } arrow(): string { return [1].map(() => this.y())[0]; } deep(): string { return (() => (() => this.y())())(); } plain(): string { return this.y(); } get acc(): string { return this.y(); } }
const x: any = { k: "x", y() { return "own" + this.k; } };
t("plain", () => D.prototype.plain.call(x)); t("arrow", () => D.prototype.arrow.call(x)); t("deep", () => D.prototype.deep.call(x)); t("gen", () => [...D.prototype.g.call(x)].join()); t("acc", () => Object.getOwnPropertyDescriptor(D.prototype, "acc")!.get!.call(x));
D.prototype.d.call(x).then((v) => console.log("async", v), (e) => console.log("async", e.name)); (async () => { for await (const v of D.prototype.ag.call(x)) console.log("ag", v); })();
t("graft", () => { const o: any = { k: "o", y: () => "oy", m: D.prototype.plain, a: D.prototype.arrow }; return [o.m(), o.a()].join(); });
t("bind", () => (D.prototype.arrow.bind(x) as () => string)()); t("apply", () => Reflect.apply(D.prototype.arrow, x, []));
export {};
