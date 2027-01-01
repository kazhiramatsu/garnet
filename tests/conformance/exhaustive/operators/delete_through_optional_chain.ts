// `delete a?.b` where the chain ends early is true and deletes nothing; a string's length and characters are not deletable.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
interface T { b?: { c?: { d?: number }; f?: () => { z?: number } }; l?: number[] }
const key = "c", log: string[] = []; const g = <V>(n: string, v: V): V => { log.push(n); return v; };
const mk = (): T => ({ b: { c: { d: 1 }, f: () => shared }, l: [1, 2] }); const shared: { z?: number } = { z: 1 };
t("1", () => { const o = mk(); return [delete o?.b, "b" in o]; }); t("2", () => { const o = mk(); return [delete o.b?.c, JSON.stringify(o)]; }); t("3", () => { const o: T = {}; return [delete o.b?.c, delete o.b?.c?.d, JSON.stringify(o)]; });
t("4", () => { const o = mk(); return [delete o.b?.[key], JSON.stringify(o)]; }); t("5", () => { const o: T = {}; return [delete o.b?.[g("key", "c")], log.join()]; }); t("6", () => { const o = mk(); return [delete o.b?.f?.().z, JSON.stringify(shared)]; });
t("7", () => { const o: any = { b: null }; return delete o?.b.c; }); t("8", () => { const o: any = undefined; return delete o?.b.c.d.e; }); t("9", () => { const o: any = undefined; return delete (o?.b); }); t("10", () => { const o = mk(); return [delete o.l?.[0], JSON.stringify(o.l)]; });
t("11", () => { const o: any = Object.freeze({ a: 1 }); return delete o?.a; }); t("12", () => { const r: unknown[] = []; for (const o of [mk(), undefined, mk()]) r.push(delete o?.b); return r; }); t("13", () => { const o = mk(); if (delete o?.l) return Object.keys(o).join(); return "no"; });
t("str", () => { const s: any = "abc"; return [delete s[5], delete s.foo]; });
for (const v of [null, undefined, "abc"] as any[]) { t("length", () => delete v.length); t("0", () => delete v[0]); t("x", () => delete v.x); t("key", () => delete v["x" + 1]); t("chain", () => delete v?.length); }
export {};
