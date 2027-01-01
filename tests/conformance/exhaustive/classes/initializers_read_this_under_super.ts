// @oracle esnext
// A derived class with a constructor of its own, whose parent has initializers alone that read `this`: they run
// with `this` bound (each was wrongly a ReferenceError, "Must call super constructor").
class C { a = 1; b = this.a + 1; }
class D extends C { b2 = this.b; constructor() { super(); this.a = 3; } }
{
  console.log(new D().b2);
}
class C2x { a = 1; b = this.a + 1; f = () => this.a; }
class D2x extends C2x { b2 = this.b; constructor() { super(); } }
{
  console.log(new D2x().b2);
}
class C3x { a = 1; b = this.a + 1; static d = 4; e?: number; f = () => this.a; readonly h = Symbol.for("h"); }
class D3x extends C3x { a = 5; b2 = this.b; get size() { return this.a; } constructor() { const k = 3; super(); this.e = k; } }
{
  const c = new C3x(); console.log(c, Object.keys(c), "e" in c); c.a = 10; console.log(c.f(), c.b);
  const d = new D3x(); console.log(d.b2, d.a, d.f(), d.e, d.size, d);
}
