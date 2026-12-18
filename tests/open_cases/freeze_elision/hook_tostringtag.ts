class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
  get [Symbol.toStringTag]() { Object.freeze(this); return "A"; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const s = Object.prototype.toString.call(a); console.log(s);
  check(a);
}
main();
