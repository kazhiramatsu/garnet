// @oracle esnext
// @ts-nocheck
// A static field is defined (CreateDataPropertyOrThrow), not assigned (Session 371, test262
// language/statements/class/elements/static-field-redeclaration): over a static method of its name it replaces the
// method (which a reader before it still sees), over a static accessor of the class it replaces the accessor, and an
// ancestor's static setter of its name does not run.
class C {
  static f = "test";
  static f = this.f + "262";
  static g() { return 45; }
  static g = this.g();
}
console.log(C.f, C.g, JSON.stringify(Object.getOwnPropertyDescriptor(C, "g")), Object.getOwnPropertyNames(C).join());
class A { static set x(v) { console.log("A setter ran", v); } static get x() { return "A getter"; } }
class B extends A { static x = 1; }
console.log(B.x, A.x, JSON.stringify(Object.getOwnPropertyDescriptor(B, "x")));
class D { static get y() { return "getter"; } static y = 2; }
console.log(D.y, JSON.stringify(Object.getOwnPropertyDescriptor(D, "y")));
class E { static h() { return 2; } static k = E.h(); static h = 7; static j = E.h; }
console.log(E.k, E.h, E.j);
class F { static m() { return "m"; } }
class G extends F { static m = "field"; }
console.log(F.m(), G.m);
