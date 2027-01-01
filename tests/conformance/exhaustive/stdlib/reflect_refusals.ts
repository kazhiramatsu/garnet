// Reflect answers false where the operation is refused, and a statement throws.
function main(): void {
  const t = (f: () => unknown): void => { try { console.log(String(f())); } catch (e) { console.log(String(e)); } };
  const o: any = Object.freeze({ a: 1, 1: 2 });
  t(() => Reflect.deleteProperty(o, "a")); t(() => Reflect.deleteProperty(o, "1")); t(() => Reflect.deleteProperty(o, "x"));
  const s: any = Object.seal({ a: 1 }); t(() => Reflect.deleteProperty(s, "a"));
  const arr: any = Object.freeze([1, 2]); t(() => Reflect.deleteProperty(arr, "0")); t(() => Reflect.deleteProperty(arr, "5")); t(() => Reflect.deleteProperty(arr, "length"));
  const p: any = {}; Object.defineProperty(p, "q", { value: 1 }); t(() => Reflect.deleteProperty(p, "q"));
  const f: any = function () {}; t(() => Reflect.deleteProperty(f, "prototype")); t(() => Reflect.deleteProperty(f, "name"));
  const ta: any = new Uint8Array(2); t(() => Reflect.deleteProperty(ta, "0")); t(() => Reflect.deleteProperty(ta, "9"));
  class A { static x = 1; y = 2; } const a: any = Object.freeze(new A()); t(() => Reflect.deleteProperty(a, "y")); t(() => Reflect.deleteProperty(A, "prototype")); t(() => Reflect.deleteProperty(A, "x"));
  const px: any = new Proxy({}, { deleteProperty() { return false; } }); t(() => Reflect.deleteProperty(px, "z"));
  const sy = Symbol("s"); const os: any = Object.freeze({ [sy]: 1 }); t(() => Reflect.deleteProperty(os, sy));
  t(() => delete o.a); t(() => delete arr[0]); t(() => delete p.q); t(() => delete a.y); t(() => delete os[sy]);
  t(() => Reflect.set(o, "a", 5)); t(() => Reflect.set(arr, "0", 5)); t(() => Reflect.set(arr, "7", 5)); t(() => Reflect.set(a, "y", 5)); t(() => Reflect.set(p, "q", 2)); t(() => Reflect.set(ta, "9", 2));
  t(() => Reflect.defineProperty(o, "n", { value: 1 })); t(() => Reflect.defineProperty(arr, "0", { value: 9 })); t(() => Reflect.defineProperty(a, "y", { value: 9 })); t(() => Reflect.defineProperty(arr, "length", { value: 0 }));
}
main();
export {};
