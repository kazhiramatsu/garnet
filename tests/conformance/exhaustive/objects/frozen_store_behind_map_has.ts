// `if (this.m.has("a")) Object.freeze(this.b)`: the map was filled through a local before it was stored in the field.
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class B { x = 0; }
class A {
  m: Map<string, number>;
  n = new Map<string, number>([["q", 1]]);
  b: B;
  constructor(b: B) {
    const t = new Map<string, number>();
    t.set("a", 1);
    this.m = t;
    this.b = b;
  }
  chain(): void {
    this.m.set("c", 1).set("d", 2);
  }
  check(): string {
    if (this.m.has("a")) {
      Object.freeze(this.b);
      return "has";
    }
    return "no";
  }
}
const b = new B();
const a = new A(b);
a.chain();
console.log(a.check());
try { b.x = 1; console.log("no throw", b.x); } catch (e) { console.log((e as Error).name); }
