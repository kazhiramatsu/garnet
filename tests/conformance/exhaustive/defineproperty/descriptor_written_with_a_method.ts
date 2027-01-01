// @oracle esnext
// A descriptor written with a method (`{ value() {} }`), with names that are none of its own, with a spread.
const o: any = {}; let n = 0; const tick = (v: any) => { n++; return v; };
Object.defineProperty(o, "m", { value() { return this === o; }, configurable: true }); console.log(o.m(), o.m.name, o.m.prototype, Object.getOwnPropertyDescriptor(o, "m")!.writable);
Object.defineProperty(o, "g", { *value() { yield 1; yield 2; } }); console.log([...o.g()]);
Object.defineProperty(o, "a", { async value() { return 3; } }); o.a().then((v: number) => console.log("async", v));
Object.defineProperty(o, "x", { value: 1, ...{}, note: tick("n") } as any); Object.defineProperty(o, "y", { value: 2, note: tick("n") } as any); console.log(o.x, o.y, n);
Object.defineProperty(o, "z", { "value": 5, "enumerable": true }); Object.defineProperty(o, "w", { value: 6, enumerable() {} } as any); console.log(Object.keys(o), o.w);
Object.defineProperties(o, { p: { value() { return "p"; } }, q: { get() { return "q"; } } }); console.log(o.p(), o.q);
console.log(Reflect.defineProperty(o, "r", { value() { return "r"; } }), o.r(), Object.create({}, { s: { value() { return "s"; } } }).s());
class C { k = 1; f() { return this.k; } } Object.defineProperty(C.prototype, "f", { value() { return this.k + 1; } }); const c = new C(); console.log(c.f());
Object.defineProperty(C.prototype, "late", { value(a: number) { return this.k + a; } }); console.log((c as any).late(4), (c as any).late.length);
Object.defineProperty(o, "e", {}); Object.defineProperty(o, "e2", { enumerable: true }); console.log("e" in o, o.e, Object.keys(o));
export {};
