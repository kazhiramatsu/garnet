class B { x = 0; }
class A {
  m = new Map<string, number>([["a", 1]]);
  b: B;
  constructor(b: B) { this.b = b; }
  check(): string {
    if (this.m.has("a")) { Object.freeze(this.b); return "has"; }
    return "no";
  }
}
const b = new B();
const a = new A(b);
console.log(a.check());
try { b.x = 1; console.log("no throw", b.x); } catch (e) { console.log((e as Error).name); }
