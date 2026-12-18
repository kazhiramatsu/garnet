// The frozen object is read back out of `Object.fromEntries([[k, a]])`.
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const o: any = Object.fromEntries([["k", a]]);
  Object.freeze(o.k);
  check(a);
}
main();
