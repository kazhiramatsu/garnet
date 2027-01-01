// a value typed as a Map, a Set, a function, a Date, a number, a RegExp, a promise or a typed array that is none of them: a method is the
// value's own by the name, or the TypeError that it has none
const w: any = JSON.parse('{"n":3,"s":"abc","z":null,"a":[1,2],"e":{},"t":true}');
w.g = new Map([["a", 1]]); w.h = new Set(["a"]); w.f = (x: number) => x; w.d = new Date(5);
function t(k: string, f: () => unknown): void { try { console.log(k, f()); } catch (e) { console.log(k, e instanceof TypeError); } }
for (const k of ["n", "s", "z", "a", "e", "t", "u", "g", "h", "f", "d"]) {
  const a: Map<string, number> = w[k], b: Set<string> = w[k], f: (x: number) => number = w[k], d: Date = w[k], n: number = w[k], p: Promise<number> = w[k], r: RegExp = w[k], c: new () => { a: number } = w[k], i: Iterable<number> = w[k], u: Uint8Array = w[k];
  t(k + " get", () => a.get("a")); t(k + " mset", () => { a.set("b", 2); return 1; }); t(k + " has", () => a.has("a")); t(k + " mfe", () => a.forEach(() => {})); t(k + " mdel", () => a.delete("zz")); t(k + " mk", () => [...a.keys()].length); if (k !== "s") t(k + " mof", () => { let q = 0; for (const [x, y] of a) q++; return q; });
  t(k + " shas", () => b.has("a")); t(k + " add", () => { b.add("q"); return 1; }); t(k + " sof", () => { let q = 0; for (const x of b) q++; return q; });
  t(k + " call", () => f(1)); t(k + " call+1", () => f(1) + 1); t(k + " fcall", () => f.call(null, 2)); t(k + " fname", () => f.name); t(k + " time", () => d.getTime()); t(k + " iso", () => d.toISOString()); t(k + " fixed", () => n.toFixed(1)); t(k + " n.tos", () => n.toString() === String(w[k]));
  t(k + " test", () => r.test("a")); t(k + " src", () => r.source); t(k + " new", () => typeof new c()); t(k + " it", () => { let q = 0; for (const x of i) q++; return q; }); t(k + " u0", () => u[0] === w[k][0]); t(k + " usub", () => typeof u.subarray(0));
  t(k + " inst", () => [a instanceof Map, b instanceof Set, d instanceof Date, r instanceof RegExp].join()); t(k + " tyf", () => typeof f);
}
(async () => { for (const k of ["n", "s", "z", "a", "e"]) { const p: Promise<number> = w[k]; try { console.log(k, "await", await p); } catch (e) { console.log(k, e instanceof TypeError); } } })();
export {};
