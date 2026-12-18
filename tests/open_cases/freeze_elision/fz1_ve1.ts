class B { x = 0; }
class A {
  m = new Map<string, number>();
  b: B;
  constructor(b: B) { this.b = b; }
  check(): string {
    if (this.m.has("a")) { Object.freeze(this.b); return "has"; }
    return "no";
  }
}
const b = new B();
const a = new A(b);
const vals = Object.values(a) as unknown[];
for (const v of vals) { if (v instanceof Map) (v as Map<string, number>).set("a", 1); }
console.log(a.check());
try { b.x = 1; console.log("no throw", b.x); } catch (e) { console.log((e as Error).name); }
