// @ts-nocheck
// A class value relinked by Object.setPrototypeOf: its own statics stay own (`C[k]`, `C.m`, its keys), what it
// inherits comes from the new prototype, and a static method's `super` reads and writes there; a null prototype
// makes `super.x` a TypeError (test262 language/expressions/assignment/target-super-*-reference-null). A class's
// [[Prototype]] is Function.prototype, so `C.call` and a static `super.toString` find Function.prototype's.
class C {
  static own = 7;
  static m() { super.x = 1; return 1; }
  static r() { return super.y; }
  static s() { return super.toString === Function.prototype.toString; }
}
const k = "own", km = "m";
console.log(Object.getPrototypeOf(C) === Function.prototype, typeof C.call, typeof C.bind, C.constructor === Function, C.s());
console.log(C[k], typeof C[km], Object.getOwnPropertyNames(C).join());
Object.setPrototypeOf(C, null);
console.log(Object.getPrototypeOf(C), typeof C.m, C.own, C[k]);
try { C.m(); console.log("m: no throw"); } catch (e) { console.log("m:", e instanceof TypeError); }
try { console.log("r:", C.r()); } catch (e) { console.log("r:", e instanceof TypeError); }
let count = 0;
class N { static m() { super.x = count += 1; } static n() { super["x" + count] = count += 1; } }
Object.setPrototypeOf(N, null);
try { N.m(); } catch (e) { console.log("rhs first:", e instanceof TypeError, count); }
try { N.n(); } catch (e) { console.log("computed:", e instanceof TypeError, count); }
const P = { y: 5, inherited: 3, set x(v: number) { console.log("P's setter", v); } };
Object.setPrototypeOf(C, P);
console.log(Object.getPrototypeOf(C) === P, C.r(), C.m(), C.inherited, C["inherited"], C[k], typeof C[km]);
console.log(Object.getOwnPropertyNames(C).join(), Object.keys(C).join(), "inherited" in C, C.hasOwnProperty("inherited"));
class D extends C {}
console.log(Object.getPrototypeOf(D) === C, D.r(), D.inherited, D[k]);
// a relink that would make a cycle, and a function that is no class
try { Object.setPrototypeOf(C, D); console.log("no throw"); } catch (e) { console.log("cycle:", e instanceof TypeError); }
function f() {}
Object.setPrototypeOf(f, null);
console.log(Object.getPrototypeOf(f), typeof f.call);
// a class without statics, relinked
class E { m() { return 1; } }
Object.setPrototypeOf(E, P);
console.log(Object.getPrototypeOf(E) === P, E.y, new E().m());
