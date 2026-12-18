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
  const n = Math.max(a as any, 0); console.log(n);
  check(a);
}
main();
