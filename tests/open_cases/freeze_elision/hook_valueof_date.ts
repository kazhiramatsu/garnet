class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
  valueOf() { Object.freeze(this); return 1; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const d = new Date(a as any); console.log(d.getTime());
  check(a);
}
main();
