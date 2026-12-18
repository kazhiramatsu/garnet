// A subclass's accessor of a name its ancestor has a getter of, with a setter alone: the subclass's property has no
// getter, so reading it is undefined; a typed read called the ancestor's getter (on main before Session 374 as well).
// The same for a method over an accessor and an accessor over a method. (`x` is typed `number | undefined`: a value
// typed `number` that holds undefined reads NaN in typed mode, a known deviation.) Session 374's review.
class A {
  _v = 1;
  get x(): number | undefined { return this._v; }
  set y(v: number) { this._v = v; }
  m(): string { return "A.m"; }
  get g(): string { return "A.g"; }
}
class C extends A {
  set x(v: number | undefined) { this._v = (v ?? 0) * 10; }
  get y(): number { return this._v + 100; }
}
class D extends A {
  get m(): any { return () => "D.m getter"; }
  g(): string { return "D.g method"; }
}
function readX(a: A): unknown { return a.x; }
const c = new C();
console.log(c.x, readX(c), readX(new A()));
c.x = 4;
console.log(c._v, c.y);
try { (c as any).y = 7; console.log("wrote", c._v); } catch (e) { console.log("y", (e as Error).constructor.name); }
const d = new D();
console.log(d.m(), typeof (d as any).g, (d as any).g());
const d2 = Object.getOwnPropertyDescriptor(C.prototype, "x")!;
console.log(typeof d2.get, typeof d2.set);
