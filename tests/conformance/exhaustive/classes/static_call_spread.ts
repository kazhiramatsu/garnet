// @ts-nocheck
// A static method called with spread arguments (a trailing comma too) takes the general call over an argument array
// (Session 371, test262 language/arguments-object/cls-decl-meth-static-args-trailing-comma-spread-operator).
const arr = [2, 3];
class C {
  static method() { return [arguments.length, ...arguments]; }
  static sum(a, b, c, d) { return a + b + c + d; }
}
class D extends C {}
console.log(C.method(42, ...[1], ...arr,), C.sum(...arr, ...arr), D.method(...arr), D.sum(1, ...[2, 3], 4));
