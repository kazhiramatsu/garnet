// A store by a name that the class has no field for: a getter refuses it, a new property leaves the fields alone.
class A { y = 5; get x(): number { return 1; } set z(v: number) { this.y = v; } }
const t = (f: () => unknown): void => { try { console.log(f()); } catch (e) { console.log((e as Error).name, (e as Error).message.replace(/#<.*>/, "O")); } };
t(() => { const a = new A(); (a as { x: number }).x = 2; return a.y; });
t(() => { (new A() as { x: number }).x = 2; });
t(() => { const a = new A(); a.z = 7; return a.y; });
t(() => { const a = new A(); (a as any).q = 7; return (a as any).q + a.y; });
t(() => { const a: { x?: number; y: number } = { y: 1, get x() { return 3; } }; (a as any).x = 4; return a.y; });
t(() => { const a = { y: 1, get x() { return 3; } }; (a as any).x = 4; return a.y; });
t(() => { const a = new A(); const b = a as { w?: number }; b.w = 4; return [b.w, a.y].join(); });
t(() => { class C { get v(): number { return 2; } } const d = new C(); (d as any)["v"] = 1; return 1; });
t(() => { class C { get v(): number { return 2; } } const d = new C(); const o = { ...d, v: 7 }; return o.v; });
t(() => { class C { k = 1; } class D extends C { get k2(): number { return this.k; } } const d = new D(); d.k++; return d.k2; });
export {};
