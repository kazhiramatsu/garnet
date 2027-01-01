// A write through a Proxy that the trap or the target refuses is a TypeError in strict code.
const t: any = { a: null, b: 1, c: 2.5 }; const h: any = { set(t: any, k: any, v: any, r: any) { const ok = Reflect.set(t, k, v, r); console.log("set", String(k), ok); return ok; } };
const p: any = new Proxy(t, h); Object.freeze(p);
for (const v of [NaN, 1, undefined, "x", null, 0]) for (const k of ["a", "b", "zz"]) { try { p[k] = v; console.log("done", k, v); } catch (e) { console.log((e as Error).name, k, v); } }
const q: any = new Proxy(Object.freeze({ a: null }), {}); for (const v of [NaN, 1, null]) { try { q.a = v; console.log("done", v); } catch (e) { console.log((e as Error).name, v); } console.log(Reflect.set(q, "a", v), Reflect.set({}, "a", v, q), Reflect.defineProperty(q, "a", { value: v })); }
console.log(Reflect.set(t, "a", NaN), Reflect.set(t, "a", NaN, t), Reflect.set(t, "a", 1), Reflect.defineProperty(t, "a", { value: NaN }), Reflect.defineProperty(t, "a", { value: null }), Reflect.defineProperty(t, "b", { value: 1 }), Reflect.defineProperty(t, "b", { value: NaN }));
const nn = Object.freeze({ n: NaN, z: 0 }); console.log(Reflect.defineProperty(nn, "n", { value: NaN }), Reflect.defineProperty(nn, "z", { value: -0 }), Reflect.defineProperty(nn, "z", { value: 0 }));
export {};
const msg = (f: () => void): void => { try { f(); console.log("done"); } catch (e) { console.log(String(e)); } };
const fr: any = Object.freeze({ a: 1, arr: [1] }); const ns: any = Object.preventExtensions({ a: 1 });
msg(() => { new Proxy(fr, {}).a = 2; }); msg(() => { new Proxy(ns, {}).b = 2; }); msg(() => { (new Proxy({}, { set: () => false }) as any).x = 2; }); msg(() => { (new Proxy({}, { defineProperty: () => false }) as any).x = 2; });
msg(() => { const k: any = "y"; (new Proxy({}, { set: () => false }) as any)[k] = 2; }); msg(() => { (new Proxy([1, 2], { set: () => false }) as any)[0] = 2; }); msg(() => { (new Proxy([1, 2], { set: () => false }) as any).push(3); }); msg(() => { (new Proxy([1, 2], { set: () => false }) as number[]).push(3); });
msg(() => { (new Proxy(new Proxy({}, { set: () => false }), {}) as any).x = 2; }); msg(() => { Object.assign(new Proxy({}, { set: () => false }), { a: 1 }); }); msg(() => { const o: any = new Proxy({ a: 1 }, { set: () => false }); o.a++; }); msg(() => { const o: any = new Proxy({ a: 1 }, { set: () => false }); o.a += 1; });
msg(() => { const o: any = new Proxy({ get a() { return 1; } }, {}); o.a = 1; }); msg(() => { const o: any = new Proxy({ a: 1 }, { set: () => false }); ({ a: o.a } = { a: 5 }); }); msg(() => { const o: any = new Proxy({ a: 1 }, { set: () => false }); for (o.a of [1]) ; });
msg(() => { const o: any = new Proxy([3, 1, 2], { set: () => false }); o.sort(); }); msg(() => { const o: any = new Proxy([3, 1, 2], { set: () => false }); o.length = 0; }); msg(() => { const o: any = new Proxy([3, 1, 2], { set: () => false }); o.reverse(); }); msg(() => { const o: any = new Proxy([3, 1, 2], { deleteProperty: () => false }); o.pop(); });
class C { x = 1; #p = 1; setP(): void { this.x = 3; } } msg(() => { (new Proxy(new C(), { set: () => false }) as C).x = 2; }); msg(() => { (new Proxy(new C(), { set: () => false }) as C).setP(); });
const sy = Symbol("s"); msg(() => { (new Proxy({}, { set: () => false }) as any)[sy] = 2; });
