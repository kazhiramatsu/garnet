// An array, a Map and a dictionary of numbers that hold something else, and callbacks the runtime gives it to.
function inc(n: number): number { return n + 1; }
function twice(n: number): number { return n * 2; }
function show(n: number): string { return typeof n + ":" + n; }
const data: any[] = ["5", null, true, 7, undefined, "x"];
function main() {
  console.log(data.map(twice).join());
  console.log(data.map(show).join());
  try { console.log(data.map(inc).join()); } catch (e) { console.log((e as Error).message); }
  console.log(data.map((n: number) => n + 1).join());
  console.log(data.reduce((a: number, b: number) => a + b, 0));
  const ns: number[] = [3, 1, 2]; const any: any = ns; any.push("4");
  console.log(ns.map((n) => n + 1).join(), ns.reduce((a, b) => a + b), ns[3] + 1, typeof ns[3]);
  let s = 0; for (const n of ns) s += n; console.log(s);
  for (let i = 0; i < ns.length; i++) { const v = ns[i]; if (i === 3) console.log(v + v, v * 1, v === 4); }
  const m = new Map<string, number>(); (m as any).set("a", "1"); m.set("b", 2);
  let t = 0; for (const [, v] of m) t += v; console.log(t); m.forEach((v, k) => console.log(k, v + 1));
  console.log(m.get("a")! + 1, [...m.values()].map((x) => x + 1).join());
  const d: Record<string, number> = {}; (d as any)["q"] = "9"; console.log(d["q"] + 1, d.q + 1, Object.values(d)[0] + 1);
}
main();
