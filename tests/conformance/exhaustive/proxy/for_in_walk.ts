// A `for..in` with a Proxy in the chain asks it for the keys first and for each descriptor when the walk reaches the key: one
// that the body has deleted is not visited. All were asked for before the first step (silently). Session 382.
const mk = (log: string[], t: any, extra: any = {}): any => new Proxy(t, { ownKeys(o) { log.push("keys"); return Reflect.ownKeys(o); }, getOwnPropertyDescriptor(o, k) { log.push("desc " + String(k)); return Reflect.getOwnPropertyDescriptor(o, k); }, has(o, k) { log.push("has " + String(k)); return Reflect.has(o, k); }, getPrototypeOf(o) { log.push("proto"); return Reflect.getPrototypeOf(o); }, get(o, k, r) { log.push("get " + String(k)); return Reflect.get(o, k, r); }, ...extra });
const show = (n: string, f: (log: string[]) => void): void => { const log: string[] = []; try { f(log); } catch (e) { log.push((e as Error).message); } console.log(n, log.join("; ")); };
show("plain", (log) => { for (const k in mk(log, { a: 1, b: 2 })) log.push("body " + k); });
show("delete", (log) => { const o: any = { a: 1, b: 2, c: 3 }; for (const k in mk(log, o)) { log.push("body " + k); delete o.b; } });
show("hidden", (log) => { const o: any = { a: 1, c: 3 }; Object.defineProperty(o, "h", { value: 1, enumerable: false, configurable: true }); for (const k in mk(log, o)) log.push("body " + k); });
show("no traps", (log) => { const o: any = { a: 1, b: 2, c: 3 }; for (const k in new Proxy(o, {})) { log.push("body " + k); delete o.b; } });
show("proto", (log) => { const p: any = { a: 1, z: 9 }; const o = Object.create(p); o.x = 1; for (const k in mk(log, o)) log.push("body " + k); });
show("proxy in the chain", (log) => { const p = mk(log, { z: 9, x: 5 }); const o = Object.create(p); o.x = 1; for (const k in o) log.push("body " + k); });
show("proxy over proxy", (log) => { for (const k in mk(log, mk(log, { a: 1 }))) log.push("body " + k); });
show("shadow not enumerable", (log) => { const p: any = { a: 1, z: 9 }; const o = Object.create(p); Object.defineProperty(o, "a", { value: 1, enumerable: false }); for (const k in mk(log, o)) log.push("body " + k); });
show("break", (log) => { for (const k in mk(log, { a: 1, b: 2 })) { log.push("body " + k); break; } });
show("array", (log) => { for (const k in mk(log, [1, 2])) log.push("body " + k); });
show("symbol key", (log) => { for (const k in mk(log, { [Symbol.iterator]: 1, q: 1 })) log.push("body " + k); });
show("deleted in the chain", (log) => { const p = mk(log, { z: 9, y: 5 }); const o = Object.create(p); o.x = 1; for (const k in o) { log.push("body " + k); if (k === "x") delete p.y; } });
export {};
