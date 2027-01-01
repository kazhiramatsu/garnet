// A write or a read by a key that is no string, of an object that refuses it and of what is no object; a symbol in a message.
const msg = (f: () => void): void => { try { f(); console.log("done"); } catch (e) { console.log(String(e)); } };
const sy = Symbol("s"), it = Symbol.iterator, no = Symbol();
for (const k of [sy, it, no] as any[]) {
  const fz: any = Object.freeze({ [k]: 1 }); const ne: any = Object.preventExtensions({ a: 1 }); const gt: any = { get [k]() { return 1; } }; const u: any = undefined; const n5: any = 5; const st: any = "str";
  msg(() => { fz[k] = 2; }); msg(() => { ne[k] = 2; }); msg(() => { gt[k] = 2; }); msg(() => { delete fz[k]; }); msg(() => { u[k] = 1; }); msg(() => { u[k]; }); msg(() => { n5[k] = 1; }); msg(() => { st[k] = 1; }); msg(() => { u[k](); });
  msg(() => { Object.defineProperty(fz, k, { value: 3 }); }); msg(() => { Object.defineProperty(ne, k, { value: 3 }); }); msg(() => { const f: any = Object.freeze([1]); f[k] = 1; }); msg(() => { const f: any = Object.freeze(function q() {}); f[k] = 1; });
  msg(() => { (new Proxy({}, { set: () => false }) as any)[k] = 2; }); msg(() => { delete (new Proxy({}, { deleteProperty: () => false }) as any)[k]; });
  msg(() => { const o: any = {}; o[k].x; }); msg(() => { const { [k]: { z } } = {} as any; });
}
msg(() => { const o: any = new Proxy([3, 1, 2], { deleteProperty: () => false }); o.pop(); }); msg(() => { const o: any = new Proxy([3, 1, 2], { deleteProperty: () => false }); o.splice(0, 1); });
msg(() => { const o: any = Object.freeze({ length: 2, 0: 1, 1: 2 }); Array.prototype.pop.call(o); });
export {};
const keys: any[] = [0, 1.5, "q", true, null, undefined, { toString() { console.log("asked"); return "k"; } }, 3n];
for (const b of [undefined, null, 5, "str", true, 7n, Symbol("b")] as any[]) for (const k of keys) { msg(() => { b[k] = 1; }); msg(() => { console.log(b[k]); }); }
