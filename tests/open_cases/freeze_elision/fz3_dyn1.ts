class Base {
  x: number = 1;
  setX(v: number): void { this.x = v; }
}
function mk(P: any): any {
  return class D extends P { y: number = 2; };
}
function main(): void {
  const D = mk(Base);
  const d: any = new D();
  Object.freeze(d);
  try {
    d.setX(5);
    console.log("no throw", d.x);
  } catch (e) {
    console.log("threw", (e as Error).constructor.name);
  }
  const b = new Base();
  b.setX(3);
  console.log(b.x);
}
main();
