// A loop's sum of values out of `any`: a number, then whatever the additions make of it, in the order V8 makes it.
const log: string[] = [];
const thing = (n: string, v: any) => ({ valueOf() { log.push(n); return v; } });
function sum(xs: any[]): any { let t: any = 0; for (let i = 0; i < xs.length; i++) { t += xs[i].x + xs[i].y; } return t; }
function left(xs: any[]): any { let t: any = 0; for (const o of xs) { t = o.x + t; } return t; }
function three(xs: any[]): any { let t: any = 0; for (const o of xs) { t += o.x + o.y + o.x; } return t; }
function typed(xs: any[]): number { let t = 0; for (const o of xs) { t += o.x + o.y; } return t; }
function nested(xs: any[]): any { let t: any = 0; for (const o of xs) { let u: any = 0; for (const p of xs) { u += p.y; } t += u + o.x; } return t; }
function branch(xs: any[]): any { let t: any = 0; for (const o of xs) { const s: any = o.x + o.y; if (o.z) t += s; } return t; }
function text(xs: any[]): any { let t: any = ""; for (const o of xs) { t += o.x; } return t; }
const show = (v: any) => console.log(typeof v, typeof v === "bigint" ? String(v) : v, Object.is(v, -0));
const sets: any[][] = [
  [{ x: 1, y: 2 }, { y: 4, x: 3, z: 1 }, { x: 0.5, y: -0 }],
  [{ x: 1, y: 2, z: 1 }, { x: "a", y: 4, z: 1 }, { x: 2, y: 3, z: 1 }],
  [{ x: 1, y: undefined, z: 1 }, { x: 1, y: 1 }],
  [{ x: null, y: true, z: 1 }, { x: [1, 2], y: {}, z: 1 }],
  [{ x: Infinity, y: 1, z: 1 }, { x: -Infinity, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }],
  [{ x: thing("a", 1), y: thing("b", 2), z: 1 }, { x: thing("c", "s"), y: thing("d", 3), z: 1 }],
  [{ x: NaN, y: 1, z: 1 }, { x: "after", y: 1, z: 1 }],
  [{ x: -0, y: -0, z: 1 }],
];
for (const xs of sets) for (const f of [sum, left, three, typed, nested, branch, text]) { show(f(xs)); }
console.log(log.join(""));
for (const f of [sum, left, three, typed, nested, branch]) { try { show(f([{ x: 1n, y: 2n, z: 1 }])); } catch (e) { console.log((e as Error).constructor.name); } }
for (const f of [sum, left, three, typed, nested, branch, text]) { try { show(f([{ x: Symbol("q"), y: 2, z: 1 }])); } catch (e) { console.log((e as Error).constructor.name); } }
let all: any = 0; for (const xs of sets) for (const o of xs) { all += o.x + o.y; } console.log(String(all).length);
