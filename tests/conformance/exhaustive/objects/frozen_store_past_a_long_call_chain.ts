// The freeze is at the end of a chain of calls longer than a bounded fixed point walks.
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class P { x: number = 1; }
function fz(o: any): void { Object.freeze(o); }
function nop(o: any): void { }
function g40(fn: any, o: any): void { fn(o); }
function g39(fn: any, o: any): void { g40(fn, o); }
function g38(fn: any, o: any): void { g39(fn, o); }
function g37(fn: any, o: any): void { g38(fn, o); }
function g36(fn: any, o: any): void { g37(fn, o); }
function g35(fn: any, o: any): void { g36(fn, o); }
function g34(fn: any, o: any): void { g35(fn, o); }
function g33(fn: any, o: any): void { g34(fn, o); }
function g32(fn: any, o: any): void { g33(fn, o); }
function g31(fn: any, o: any): void { g32(fn, o); }
function g30(fn: any, o: any): void { g31(fn, o); }
function g29(fn: any, o: any): void { g30(fn, o); }
function g28(fn: any, o: any): void { g29(fn, o); }
function g27(fn: any, o: any): void { g28(fn, o); }
function g26(fn: any, o: any): void { g27(fn, o); }
function g25(fn: any, o: any): void { g26(fn, o); }
function g24(fn: any, o: any): void { g25(fn, o); }
function g23(fn: any, o: any): void { g24(fn, o); }
function g22(fn: any, o: any): void { g23(fn, o); }
function g21(fn: any, o: any): void { g22(fn, o); }
function g20(fn: any, o: any): void { g21(fn, o); }
function g19(fn: any, o: any): void { g20(fn, o); }
function g18(fn: any, o: any): void { g19(fn, o); }
function g17(fn: any, o: any): void { g18(fn, o); }
function g16(fn: any, o: any): void { g17(fn, o); }
function g15(fn: any, o: any): void { g16(fn, o); }
function g14(fn: any, o: any): void { g15(fn, o); }
function g13(fn: any, o: any): void { g14(fn, o); }
function g12(fn: any, o: any): void { g13(fn, o); }
function g11(fn: any, o: any): void { g12(fn, o); }
function g10(fn: any, o: any): void { g11(fn, o); }
function g9(fn: any, o: any): void { g10(fn, o); }
function g8(fn: any, o: any): void { g9(fn, o); }
function g7(fn: any, o: any): void { g8(fn, o); }
function g6(fn: any, o: any): void { g7(fn, o); }
function g5(fn: any, o: any): void { g6(fn, o); }
function g4(fn: any, o: any): void { g5(fn, o); }
function g3(fn: any, o: any): void { g4(fn, o); }
function g2(fn: any, o: any): void { g3(fn, o); }
function g1(fn: any, o: any): void { g2(fn, o); }
function attempt(): string {
  const p = new P();
  const f = Date.now() > 0 ? fz : nop;
  g1(f, p);
  p.x = 2;
  return "no throw " + p.x + " " + Object.isFrozen(p);
}
function main() {
  try {
    console.log(attempt());
  } catch (e) {
    console.log("threw", (e as Error).constructor.name);
  }
}
main();
