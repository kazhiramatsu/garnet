class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const o = { k: a };
  const ds: any = Object.getOwnPropertyDescriptors(o);
  Object.freeze(ds.k.value);
  check(a);
}
main();
