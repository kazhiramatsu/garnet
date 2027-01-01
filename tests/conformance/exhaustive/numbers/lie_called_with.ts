// A number that is none, given through call, bind, apply and callbacks, and put into an array that has only numbers by its type.
const wild: any = { s: "5", z: null, t: true, n: 6 };
function f0(p0: number): number { return p0 + 1; }
function f1(p0: number): number { return f0.call(1, p0); }
function f2(p0: number): number { const g = f0.bind(null, p0); return g(); }
function f3(p0: number): number { return f0.apply(null, [p0]); }
note(f1(wild.s)); note(f2(wild.s)); note(f3(wild.s)); note(f1(2)); note(f0.call(null, wild.s)); note([1, 2].reduce(f0 as (a: number, b: number) => number, wild.s));
function second(p0: number, p1: number): number { return p1 + 1; }
function later(p0: number): number { return second.call(1, 1, p0); }
console.log(later(wild.s), second.call(null, 1, wild.z));
const xs: number[] = [4, 5, 6]; class Kept { q: number = 1; } const kept = new Kept();
function keep(): void { kept.q = xs.find((v) => v > 0 || true)!; }
function put(p0: number): void { (xs as any)[0] = p0; keep(); }
(put as any)(wild.s); console.log(kept.q + 1, xs);
class Early { n: number; constructor(n: number) { this.n = n; } } class Later extends Early { }
const down = (p0: number): number => { const v2: number = p0--; const l = new Later(v2); console.log(l.n, v2, p0); return p0; };
console.log(down.call(null, wild.s), down(wild.s));
function note(x: number): void { console.log(x, typeof x); }
function str(): number { return "5" as any; }
console.log(str(), typeof str());
