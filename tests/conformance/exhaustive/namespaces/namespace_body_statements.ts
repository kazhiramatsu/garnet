// The statements of a namespace's body run (all but declarations were dropped, silently), its functions are there from
// the start, `namespace A.B {}` makes both, and `import C = A.B` is another name of it.
namespace N { export function f() { return hid + 1; }
const hid = 4; export const v2 = f(); let n = 0;
for (let i = 0; i < 3; i++) { n += i; } if (n > 2) { console.log("in", n); } export let count = 0; count++; count += 5; export const get = () => count; try { null!; } finally { n = 9; } export const seen = n; }
console.log(N.v2, N.count, N.get(), N.seen);
namespace Only { console.log("only effects"); }
namespace Ty { export interface I { a: number } export type T = I; }
const t: Ty.T = { a: 1 };
console.log(t, typeof N);
namespace N2 { export const a = 1; export let b = 2; export function f() { return a + b; } }
console.log(N2.f(), N2.b); N2.b = 7;
console.log(N2.f(), N2.b);
namespace N2 { export const late = f() + 1; export function g() { return b * 2; } b = 9; }
console.log(N2.late, N2.f(), N2.g(), N2.b, Object.keys(N2));
namespace O3 { export function mk() { return mk.n++; } export namespace mk { export let n = 1; } export namespace P { const k = 2; export const f = () => k * P.z; export const z = 3; } export class C { static s = P.z; x = mk(); } export namespace C { export const d = C.s + 1; } }
console.log(O3.mk(), O3.mk(), O3.P.f(), O3.C.d, new O3.C().x, Object.keys(O3));
import P3 = O3.P;
import mkk3 = O3.mk;
import z3 = O3.P.z;
import K3 = O3.C;
console.log(P3.f(), mkk3(), z3, new K3().x, K3.d);
namespace Deep3.One.Two { export const q = 1; export function r() { return q + Three.s; } export namespace Three { export const s = 5; } }
namespace Deep3.One { export const t = Two.r(); }
console.log(Deep3.One.Two.r(), Deep3.One.t, Deep3);
import Tw3 = Deep3.One.Two;
console.log(Tw3.q);
namespace N4 { export namespace In { export const z = 10; } export class K { v = 1; } export enum NE { Q }
const hid = 5; export const ar = () => hid; }
console.log(N4.In.z, new N4.K().v, N4.NE.Q, N4.NE[0], N4.ar(), Object.keys(N4));
namespace N4.In { export const y = z + 1; }
console.log(N4.In.y, N4.In);
namespace A4.B.C { export const q = 1; }
console.log(A4.B.C.q, A4);
import C4 = A4.B.C;
console.log(C4.q);
