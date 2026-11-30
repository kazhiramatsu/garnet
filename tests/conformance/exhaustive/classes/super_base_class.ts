// @ts-nocheck
// `super` in a class without `extends`: a property and a call of it reach the home object's prototype
// (Object.prototype for a method, Function.prototype for a static one), read at run time; a member no class on the
// chain declares, in a derived class too, takes the same path. (A class's own text is not kept: its toString is
// the NativeFunction form, so it is not printed here.)
class C {
  static s() { return super.toString === Function.prototype.toString; }
  static b() { return typeof super.bind; }
  m() { return super.toString(); }
  k() { return super["hasOwnProperty"]("m"); }
  h() { return super.hasOwnProperty("x"); }
  v() { return super.valueOf() === this; }
}
const c = new C();
console.log(C.s(), C.b(), c.m(), c.k(), c.h(), c.v());
class D extends C {
  m() { return "D:" + super.m() + ":" + super.valueOf().constructor.name; }
  static s2() { return super.s() && super.toString === Function.prototype.toString; }
}
console.log(new D().m(), D.s2());
Object.setPrototypeOf(C.prototype, { toString() { return "relinked"; } });
console.log(c.m(), new D().m().slice(0, 12));
