// A method that the program puts on one array, Map, Set, Date, RegExp, Promise or function: its calls take it, the other values keep the library's.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
t("array", () => { const a = [1, 2]; const log: number[] = []; a.push = (...xs: number[]) => { log.push(...xs); return -1; }; const r = a.push(3, 4); return [r, a.length, log.join("|")].join(); });
t("array other", () => { const b = [1]; b.push(2); return b.length; });
t("map", () => { const m = new Map<string, number>([["a", 1]]); m.get = (k) => 99; m.has = () => false; return [m.get("a"), m.has("a"), m.size, new Map([["a", 5]]).get("a")].join(); });
t("set", () => { const s = new Set<number>(); const add = s.add; s.add = function (v) { add.call(this, v * 2); return this; }; s.add(4).add(5); return [...s].join(); });
t("date", () => { const d = new Date(5); d.getTime = () => 7; d.toISOString = () => "iso"; return [d.getTime(), d.toISOString(), JSON.stringify(d), d.getFullYear() > 1900].join(); });
t("date comp", () => { const d = new Date(5); d.getFullYear = () => 7; d.toString = () => "str"; return [d.getFullYear(), `${d}`, d.toString()].join(); });
t("regexp", () => { const r = /a/g; r.test = () => true; r.exec = () => null; return [r.test("zzz"), r.exec("a")].join(); });
t("promise", () => { const p = Promise.resolve(1); p.then = (() => "then") as any; return p.then(() => 1) as any; });
t("typed array", () => { const u = new Uint8Array(3); u.fill = function () { return this; }; return u.fill(7).join(); });
t("function", () => { const f = (x: number): number => x; f.call = (() => "own") as any; f.toString = () => "src"; return [(f as any).call(1), f.toString(), `${f}`].join(); });
t("define", () => { const a = [3, 1, 2]; Object.defineProperty(a, "map", { value: () => "own" }); return a.map((x) => x) as any; });
t("assign", () => { const a = Object.assign([3, 1, 2], { join: () => "own" }); return a.join(); });
t("element", () => { const a = [3, 1, 2]; a["indexOf"] = () => 77; return a.indexOf(3); });
t("error", () => { const e = new Error("m"); e.toString = () => "own"; return [e.toString(), String(e), `${e}`].join(); });
export {};
