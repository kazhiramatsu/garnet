// The same for getters without a setter, deletes, definitions and prototypes.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
class A { get x(): number { return 1; } static get s(): number { return 1; } } class B extends A { toString(): string { return "b"; } }
const a: any = new A(), b: any = new B();
t("getter class", () => { a.x = 2; }); t("getter sub", () => { b.x = 2; }); t("getter typed", () => { (new A() as { x: number }).x = 2; });
t("getter object", () => { const o: any = { get x() { return 1; } }; o.x = 2; }); t("getter null proto", () => { const o: any = Object.create(null, { x: { get() { return 1; } } }); o.x = 2; });
t("getter array", () => { const o: any = []; Object.defineProperty(o, "x", { get() { return 1; } }); o.x = 2; });
t("getter inherited", () => { const o: any = Object.create({ get x() { return 1; } }); o.x = 2; });
t("map size", () => { (new Map() as any).size = 2; }); t("set size", () => { (new Set() as any).size = 2; }); t("typed length", () => { (new Uint8Array(2) as any).length = 2; }); t("regexp flags", () => { (/x/ as any).global = true; }); t("buffer", () => { (new ArrayBuffer(2) as any).byteLength = 2; }); t("dataview", () => { (new DataView(new ArrayBuffer(2)) as any).byteLength = 2; }); t("description", () => { (Symbol("q") as any).description = "2"; });
t("super getter", () => { class C extends A { set x(v: number) { (super.x as any) = v; } } new C().x = 1; });
t("super readonly", () => { class P { r(): void {} } Object.defineProperty(P.prototype, "r", { value: 1 }); class C extends P { go(v: number): void { (super.r as any) = v; } } new C().go(1); });
t("super object", () => { const o: any = { __proto__: { get x() { return 1; } }, set x(v: number) { super.x = v; } }; o.x = 1; });
t("delete class", () => { const o: any = Object.freeze(new A()); delete o.zz; Object.defineProperty(a, "k", { value: 1 }); delete a.k; }); t("delete sub", () => { Object.defineProperty(b, "k", { value: 1 }); delete b.k; }); t("delete object", () => { const o: any = Object.freeze({ k: 1 }); delete o.k; }); t("delete null proto", () => { const o: any = Object.freeze(Object.assign(Object.create(null), { k: 1 })); delete o.k; }); t("delete map", () => { const o: any = Object.freeze(Object.assign(new Map(), { k: 1 })); delete o.k; });
t("delete error", () => { const o: any = Object.freeze(Object.assign(new RangeError("m"), { k: 1 })); delete o.k; });
t("delete typed", () => { const o: any = new Uint8Array(1); delete o[0]; }); t("delete array", () => { const o: any = Object.freeze([1]); delete o[0]; }); t("delete length", () => { const o: any = [1]; delete o.length; }); t("delete regexp", () => { const o: any = /x/; delete o.lastIndex; });
t("delete prototype", () => { const o: any = function (): void {}; try { delete o.prototype; } catch (e) { throw new Error((e as Error).message.slice(0, 40)); } });
t("redefine", () => { Object.defineProperty(a, "k", { value: 2 }); }); t("extend", () => { const o: any = Object.freeze(new A()); o.zz = 1; }); t("extend array", () => { const o: any = Object.freeze([1]); o.push(1); }); t("extend array index", () => { const o: any = Object.preventExtensions([1]); o[3] = 1; }); t("array length", () => { const o: any = Object.freeze([1]); o.length = 0; }); t("array element", () => { const o: any = Object.freeze([1]); o[0] = 0; });
t("set proto", () => { Object.setPrototypeOf(Object.freeze(new A()), null); }); t("set proto array", () => { Object.setPrototypeOf(Object.freeze([1]), null); }); t("set proto map", () => { Object.setPrototypeOf(Object.freeze(new Map()), null); });
t("define on frozen", () => { Object.defineProperty(Object.freeze(new A()), "q", { value: 1 }); });
export {};
