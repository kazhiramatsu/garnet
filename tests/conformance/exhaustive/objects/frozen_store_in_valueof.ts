// `valueOf() { Object.freeze(this); }`, run by a comparison.
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
  valueOf() { Object.freeze(this); return 1; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const n = (a as any) < 5; console.log(n);
  check(a);
}
main();
