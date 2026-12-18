// `toString() { Object.freeze(this); }`, run by a string concatenation; a second class stays writable.
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class A {
  x = 1;
  toString(): string { Object.freeze(this); return "a"; }
  setX(v: number) { this.x = v; }
}
class B { y = 1; setY(v: number) { this.y = v; } }
function main() {
  const a = new A();
  const b = new B();
  const s = "" + a;
  console.log(s);
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
  try { b.setY(2); console.log("no throw", b.y); } catch (e) { console.log((e as Error).name); }
}
main();
