class A {
  x: number = 1;
  setX(v: number) { this.x = v; }

}
class T { set k(v: any) { Object.freeze(v); } }

function check(a: A) {
  try { a.setX(2); console.log("no throw", a.x); } catch (e) { console.log((e as Error).name); }
}

function main() {
  const a = new A();
  const t = new T(); Reflect.set(t, "k", a);
  check(a);
}
main();
