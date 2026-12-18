class A {
  x: number = 1;
  setX(v: number) { this.x = v; }
}

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const holder: any = {};
  Reflect.set({}, "k", a, holder);
  Object.freeze(holder.k);
  check(a);
}
main();
