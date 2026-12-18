// A parameter's fact is the join of the arguments of the calls that reach it, found as a greatest fixed
// point over the call graph: one round lowers one link of a chain. Two of the analyses stopped at a bound
// of rounds (32, 16) with what they had, so the parameter of the last function of a longer chain kept
// "an object at every call" / "a Uint8Array at every call": `f1(undefined)` was a fault 40 calls down
// (V8: a TypeError), and an array passed as a Uint8Array read NaN 20 calls down.
class P { x: number = 1; get(): number { return this.x; } }
function f40(p: P, i: number): number { return p.x + i; }
function f39(p: P, i: number): number { return f40(p, i) + 1; }
function f38(p: P, i: number): number { return f39(p, i) + 1; }
function f37(p: P, i: number): number { return f38(p, i) + 1; }
function f36(p: P, i: number): number { return f37(p, i) + 1; }
function f35(p: P, i: number): number { return f36(p, i) + 1; }
function f34(p: P, i: number): number { return f35(p, i) + 1; }
function f33(p: P, i: number): number { return f34(p, i) + 1; }
function f32(p: P, i: number): number { return f33(p, i) + 1; }
function f31(p: P, i: number): number { return f32(p, i) + 1; }
function f30(p: P, i: number): number { return f31(p, i) + 1; }
function f29(p: P, i: number): number { return f30(p, i) + 1; }
function f28(p: P, i: number): number { return f29(p, i) + 1; }
function f27(p: P, i: number): number { return f28(p, i) + 1; }
function f26(p: P, i: number): number { return f27(p, i) + 1; }
function f25(p: P, i: number): number { return f26(p, i) + 1; }
function f24(p: P, i: number): number { return f25(p, i) + 1; }
function f23(p: P, i: number): number { return f24(p, i) + 1; }
function f22(p: P, i: number): number { return f23(p, i) + 1; }
function f21(p: P, i: number): number { return f22(p, i) + 1; }
function f20(p: P, i: number): number { return f21(p, i) + 1; }
function f19(p: P, i: number): number { return f20(p, i) + 1; }
function f18(p: P, i: number): number { return f19(p, i) + 1; }
function f17(p: P, i: number): number { return f18(p, i) + 1; }
function f16(p: P, i: number): number { return f17(p, i) + 1; }
function f15(p: P, i: number): number { return f16(p, i) + 1; }
function f14(p: P, i: number): number { return f15(p, i) + 1; }
function f13(p: P, i: number): number { return f14(p, i) + 1; }
function f12(p: P, i: number): number { return f13(p, i) + 1; }
function f11(p: P, i: number): number { return f12(p, i) + 1; }
function f10(p: P, i: number): number { return f11(p, i) + 1; }
function f9(p: P, i: number): number { return f10(p, i) + 1; }
function f8(p: P, i: number): number { return f9(p, i) + 1; }
function f7(p: P, i: number): number { return f8(p, i) + 1; }
function f6(p: P, i: number): number { return f7(p, i) + 1; }
function f5(p: P, i: number): number { return f6(p, i) + 1; }
function f4(p: P, i: number): number { return f5(p, i) + 1; }
function f3(p: P, i: number): number { return f4(p, i) + 1; }
function f2(p: P, i: number): number { return f3(p, i) + 1; }
function f1(p: P, i: number): number { return f2(p, i) + 1; }
function main(): void {
  const p = new P();
  console.log(f1(p, 1));
  const bad: any = undefined;
  try { console.log(f1(bad as P, 1)); } catch (e) { console.log("caught", (e as Error).constructor.name); }
  const o: any = { x: 5 };
  try { console.log(f1(o as P, 1)); } catch (e) { console.log("caught", (e as Error).constructor.name); }
}
main();

function g20(a: Uint8Array, i: number): number { return a[i] + a.length; }
function g19(a: Uint8Array, i: number): number { return g20(a, i) + 1; }
function g18(a: Uint8Array, i: number): number { return g19(a, i) + 1; }
function g17(a: Uint8Array, i: number): number { return g18(a, i) + 1; }
function g16(a: Uint8Array, i: number): number { return g17(a, i) + 1; }
function g15(a: Uint8Array, i: number): number { return g16(a, i) + 1; }
function g14(a: Uint8Array, i: number): number { return g15(a, i) + 1; }
function g13(a: Uint8Array, i: number): number { return g14(a, i) + 1; }
function g12(a: Uint8Array, i: number): number { return g13(a, i) + 1; }
function g11(a: Uint8Array, i: number): number { return g12(a, i) + 1; }
function g10(a: Uint8Array, i: number): number { return g11(a, i) + 1; }
function g9(a: Uint8Array, i: number): number { return g10(a, i) + 1; }
function g8(a: Uint8Array, i: number): number { return g9(a, i) + 1; }
function g7(a: Uint8Array, i: number): number { return g8(a, i) + 1; }
function g6(a: Uint8Array, i: number): number { return g7(a, i) + 1; }
function g5(a: Uint8Array, i: number): number { return g6(a, i) + 1; }
function g4(a: Uint8Array, i: number): number { return g5(a, i) + 1; }
function g3(a: Uint8Array, i: number): number { return g4(a, i) + 1; }
function g2(a: Uint8Array, i: number): number { return g3(a, i) + 1; }
function g1(a: Uint8Array, i: number): number { return g2(a, i) + 1; }
function typedArrays() {
  const u = new Uint8Array(4);
  u[1] = 7;
  console.log(g20(u, 1));
  const fake: any = [10, 20, 30];
  console.log(g1(fake as Uint8Array, 1));
}
typedArrays();
