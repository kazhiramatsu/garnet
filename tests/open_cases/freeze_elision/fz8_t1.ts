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
