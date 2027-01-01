// Numbers that are none through module variables, defaults, rest parameters, closures, generators, promises and getters.
const src: any = { a: "1", b: null, c: [1, "2"], f: () => "9", *g() { yield "4"; yield 5; } };
let top: number = src.a; const fixed: number = src.a;
function def(n: number = src.a): number { return n + 1; }
function rest(...ns: number[]): number { let s = 0; for (const n of ns) s += n; return s; }
function cap(n: number): () => number { return () => n + 1; }
function bump(): void { top += 1; }
async function later(): Promise<number> { return src.a; }
async function main() {
  console.log(top + 1, fixed + 1, def(), def(2), rest(...src.c), rest(src.a, 1), cap(src.a)());
  bump(); console.log(top); const r: number = src.f(); console.log(r + 1);
  for (const v of src.g() as Iterable<number>) console.log(v + 1);
  const l = await later(); console.log(l + 1);
  let w = 1; const set = (v: number) => { w = v; }; set(src.a); console.log(w + 1);
  const o = { n: src.a as any as number, get m(): number { return src.a; } }; console.log(o.m + 1);
  const sw: number = src.a; switch (sw) { case 1: console.log("one"); break; default: console.log("other"); }
  console.log(Math.max(src.a, 0), (src.a as number | string) + 1, `${sw}!`, sw > 0, sw == 1, sw === 1, -sw, +sw, ~sw, sw ? 1 : 2);
  const tern: number = Math.random() < 2 ? src.a : 1; console.log(tern + 1); const nn: number = src.b ?? src.a; console.log(nn + 1);
}
main();
