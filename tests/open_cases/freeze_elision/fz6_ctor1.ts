class A { v: number = 1; set(n: number): void { this.v = n; } }
class B { v: number = 1; set(n: number): void { this.v = n; } }
class Holder {
  held: any;
  constructor(h: any) { this.held = h; }
  clone(h: any): Holder { return new (this.constructor as any)(h); }
}
function main(): void {
  const a = new A();
  const b = new B();
  const h1 = new Holder(a);
  const h2 = h1.clone(b);
  Object.freeze(h2.held);
  try { b.set(5); console.log("no throw", b.v); } catch (e) { console.log((e as Error).name); }
  a.set(3);
  console.log(a.v);
}
main();
