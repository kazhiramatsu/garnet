// Object.setPrototypeOf, Reflect.setPrototypeOf and __proto__ on a class itself: the statics it inherits are the
// new parent's (the old parent's static methods and getters were called, silently).
class A { static s() { return "A"; } static get g() { return "Ag"; } static v = 1; static call() { return this.s() + this.g + this.v; } }
class B extends A { static t() { return this.s() + this.g; } }
class X { static s() { return "X"; } static get g() { return "Xg"; } static v = 9; }
class C extends A { }
class D extends A { }
class E extends A { }
{
  console.log(B.s(), B.g, B.v, B.t(), B.call()); Object.setPrototypeOf(B, X); console.log(B.s(), B.g, B.v, B.t(), (B as any).call);
  Reflect.setPrototypeOf(C, X); console.log(C.s(), C.g, C.v); (D as any).__proto__ = X; console.log(D.s(), D.g, D.v);
  const rel = (c: any, p: any) => Object.setPrototypeOf(c, p); rel(E, X); console.log(E.s(), E.g, E.v);
}
class A2x { m() { return "A"; } static s() { return "As"; } get g() { return "Ag"; } }
class B2x extends A2x { n() { return this.m() + super.m(); } static t() { return this.s() + super.s(); } }
class X2x { m() { return "X"; } static s() { return "Xs"; } get g() { return "Xg"; } }
{
  const b = new B2x(); console.log(b.n(), B2x.t(), b.g, B2x.s());
  Object.setPrototypeOf(B2x.prototype, X2x.prototype); console.log(b.n(), b.m(), b.g, b instanceof A2x, b instanceof X2x);
  Object.setPrototypeOf(B2x, X2x); console.log(B2x.t(), B2x.s());
  const c = new A2x(); Object.setPrototypeOf(c, X2x.prototype); console.log(c.m(), c.g, c instanceof A2x);
}
