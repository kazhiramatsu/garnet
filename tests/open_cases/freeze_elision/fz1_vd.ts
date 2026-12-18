class B { x = 0; }
class A {
  m = new Map<string, number>();
  b: B;
  constructor(b: B) { this.b = b; }
  add(): void { this.m.set("c", 1).set("a", 2); }
  check(): string {
    if (this.m.has("a")) { Object.freeze(this.b); return "has"; }
    return "no";
  }
}
const b = new B();
const a = new A(b);
a.add();
console.log(a.check());
try { b.x = 1; console.log("no throw", b.x); } catch (e) { console.log((e as Error).name); }
