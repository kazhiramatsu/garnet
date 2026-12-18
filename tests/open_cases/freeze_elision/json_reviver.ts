class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const r = JSON.parse("1", () => a);
  Object.freeze(r);
  check(a);
}
main();
