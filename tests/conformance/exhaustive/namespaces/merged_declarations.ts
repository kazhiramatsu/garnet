// An enum, a function or a namespace declared in parts is one object (the second part replaced the first, silently),
// and a class in a namespace has its static initializers and reads the namespace's exported variables.
enum E { A, B = 5 }
enum E { H = 100, K = B + 1, L = Math.max(H, 3) }
console.log(E, E.A, E[5], E.H, E.K, E.L);
enum X { P = "p" }
namespace X { export const all: X[] = [X.P]; export function parse(s: string) { return all.find((x) => x === s); } }
console.log(X.parse("p"), X, Object.keys(X));
function fn2() { return fn2.count++; }
namespace fn2 { export let count = 3; export const k = "k"; }
console.log(fn2(), fn2(), fn2.count, fn2.k, Object.keys(fn2));
function late2() { return late2.cfg.n; } late2.cfg = { n: 1 };
namespace late2 { export let more = 2; }
console.log(late2(), late2.more);
class Cl3 { static s = 1; m() { return Cl3.t; } }
namespace Cl3 { export const t = Cl3.s + 1; export interface I { a: 1 } }
console.log(Cl3.t, Object.keys(Cl3), new Cl3().m());
function box3() { enum L { A, B }
enum L { C = 2 }
const o = L; return () => [L[0], L.C, Object.keys(o).length]; }
console.log(box3()(), box3()());
enum Fl3 { a = 1, b = 2, c = a | b, d = "x".length, e = -1, f = ~a }
console.log(Fl3, Fl3[-1]);
enum Color4 { Red = "r", Green = "g" }
namespace Color4 { export function parse(s: string): Color4 | undefined { return Object.values(Color4).find((c) => c === s) as Color4; } export const all = [Color4.Red, Color4.Green]; }
console.log(Color4.parse("g"), Color4.all, Object.keys(Color4));
class Opt4 { constructor(x: Opt4.Cfg) { this.c = x; } c: Opt4.Cfg; }
namespace Opt4 { export interface Cfg { a: number } export const def: Cfg = { a: 1 }; }
console.log(new Opt4(Opt4.def).c.a);
function cfg4(o: cfg4.Options = cfg4.defaults) { return o.v; }
namespace cfg4 { export interface Options { v: number } export const defaults: Options = { v: 42 }; export function with2(v: number) { return cfg4({ v }); } }
console.log(cfg4(), cfg4.with2(7), cfg4.defaults);
const use4 = (f: typeof cfg4) => f.defaults.v;
console.log(use4(cfg4));
namespace N5 { const k = 2; export let u = 1;
class Hid { static t = k * 3; static up() { return ++u; } get g() { return k + u; } } export class A<T> { v: T; constructor(v: T) { this.v = v; } static make<T>(v: T) { return new A(v); } h = Hid.t; ["c" + "d"]() { return u; } } export class B extends A<number> { constructor() { super(Hid.up()); } } export abstract class Ab { abstract q(): number; } export const E1 = class extends Ab { q() { return new Hid().g; } }; }
const b5 = new N5.B();
console.log(b5.v, b5.h, (b5 as any).cd(), N5.A.make("x").v, N5.u, new N5.E1().q(), b5 instanceof N5.A, N5.A.name, Object.keys(N5));
namespace N6 { export let b = 2; export class K { v = b; } } N6.b = 7;
console.log(new N6.K().v);
namespace O7 { export function mk() { return 1; } export class C { x = mk(); } export namespace C { export const d = 1; } }
console.log(new O7.C().x);
