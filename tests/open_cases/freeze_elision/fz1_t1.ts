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
