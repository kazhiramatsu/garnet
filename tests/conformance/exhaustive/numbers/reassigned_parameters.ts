// A parameter, and what a catch binds, has a first value that no assignment of the function gives. What the numeric facts
// concluded from the assignments alone was wrong: `if (x < 0) x = 0; return x + 1` added an integer, f(0.75) was 1.
function when1(x: number, n: number): number { if (n > 5) x = 3; const y = x + 1; return y * 2; }
function when2(x: number, n: number): number { if (n > 5) x = 3; return x % 7; }
function when3(x: number, n: number): number { if (n > 5) { x = 3; } let s = 0; for (let i = 0; i < 3; i++) { s = s + x; } return s; }
function when4(x: number, n: number): number { if (n > 5) { x = 3; } const m = x & 1; return (x + m) / 2; }
console.log(when1(0.5, 2), when1(-3.25, 9), when2(9.5, 3), when2(-1e300, 2), when3(0.25, 2), when3(10.5, 7), when4(2.75, 1), when4(1.5, 7));
function t(n: number): number { try { throw 0.25; } catch (e: any) { if (n > 5) e = 3; const y = (e as number) * 2; return y; } }
function u(n: number): number { try { throw 0.25; } catch (e) { let z: number = e as number; if (n > 5) z = 3; return z + 1; } }
class A { v: number; constructor(v: number) { this.v = v; } m(x: number, n: number): number { if (n > 5) x = 3; return x * 2 + this.v; } }
const a = new A(1.5);
const cl = (x: number, n: number): number => { if (n > 5) x = 3; const y = x + 1; return y * 2; };
function outer(q: number): (n: number) => number { return (n: number) => { if (n > 5) q = 3; const y = q + 1; return y * 2; }; }
function* gen(x: number, n: number): Generator<number> { if (n > 5) x = 3; const y = x + 1; yield y * 2; yield x; }
async function as(x: number, n: number): Promise<number> { if (n > 5) x = 3; const y = x + 1; await null; return y * 2; }
function dflt(x: number = 0.5, n: number = 1): number { if (n > 5) x = 3; const y = x + 1; return y * 2; }
function rec(x: number, n: number): number { if (n > 5) x = 3; if (n <= 0) return x + 1; return rec(x / 2, n - 1); }
function wide(x: number, n: number): number { if (n > 5) x = 3; const y = x + 1; return y * 2; }
function str(x: number, n: number, s: string): string { if (n > 5) x = 3; const y = x + 1; return s + y * 2; }
function arr(x: number, n: number, xs: number[]): number { if (n > 5) x = 1; xs[0] = x + 1; return xs[x] === undefined ? -1 : xs[x]; }
console.log(t(1), t(9), u(1), u(9), a.m(0.5, 1), a.m(0.5, 9), cl(0.5, 1), cl(0.5, 9), outer(0.5)(1), outer(0.5)(9));
console.log([...gen(0.5, 1)], [...gen(0.5, 9)], dflt(), dflt(0.25), dflt(0.25, 8), rec(0.5, 3), rec(0.7, 8));
console.log([0.5, 1.25].map((v, i) => { if (i > 5) v = 3; const y = v + 1; return y * 2; }), (wide as any)(0.5, 2), [0.5, 2.5].map(wide), str(0.5, 1, "s"), arr(0.5, 1, [1, 2]), arr(0.5, 9, [1, 2]));
as(0.5, 1).then((v) => console.log(v));
function lerp(a: number, b: number, t: number): number { if (t < 0) t = 0; if (t > 1) t = 1; return a + (b - a) * t; }
function clampStep(x: number): number { if (x < 0) x = 0; const y = x + 1; return y; }
function half(x: number): number { if (x > 10) x = 10; return x / 2 + (x % 3); }
function pad(x: number, w: number): string { if (w < 2) w = 2; return x.toFixed(w); }
console.log(lerp(0, 10, 0.25), lerp(0, 10, -0.5), lerp(1, 2, 3.5), clampStep(0.75), clampStep(-0.75), half(9.5), half(11.5), pad(1.005, 1), pad(2.5, 3));
function first(x: number, k: number): number { let s = 0; while (k > 0) { s = s + x % 7; x = 3; k = k - 1; } return s; }
function second(x: number, k: number): string { let s = ""; for (let i = 0; i < k; i++) { s += (x % 5) + ","; x = 12; } return s; }
function third(x: number, m: number): number { let s = 0; for (let i = 0; i < m; i++) { s = (s + x) % 10; x = i % 4; } return s; }
const f: any = first, g: any = second, h: any = third;
console.log(f(-20, 2), f(2.5, 2), f(1e300, 2), first(100, 2), first(-4, 3));
console.log(g(-3, 3), g(99.5, 2), second(14, 2), second(-1, 2));
console.log(h(-33, 3), h(19, 3), third(500, 3), third(-7, 2), third(0.5, 2));
function loop1(x: number, n: number): number { let s = 0; while (n > 0) { const y = x + 1; s = s + y % 7; x = 3; n = n - 1; } return s; }
function loop2(x: number, n: number): number { let s = 0; let i = 0; while (i < n) { const y = x + 1; s = s + y; x = i; i = i + 1; } return s; }
function loop3(x: number, n: number): number { let i = 0; while (i < n) { const y = x * 2; if (y > 6) return y; x = x + 0; x = 4; i = i + 1; } return x; }
console.log(loop1(0.5, 2), loop1(-3.25, 3), loop2(0.5, 3), loop2(1e300, 2), loop3(0.25, 2), loop3(10.5, 1), loop3(-0, 0), loop3(0.5, 1));
