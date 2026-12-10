// @ts-nocheck
// `static constructor() {}` is a static method named "constructor", beside the class's constructor; so are its async,
// generator and accessor forms (Session 371, test262 language/expressions/class/elements/syntax/valid/
// grammar-static-ctor-*-valid; TypeScript takes it for a constructor, 1089).
var C = class {
  static constructor() { return "static"; }
  constructor() { this.made = true; }
};
console.log(C.hasOwnProperty("constructor"), C.prototype.hasOwnProperty("constructor"), C.prototype.constructor === C,
  C.prototype.constructor !== C.constructor, C.constructor(), new C().made);
class D { static async constructor() { return 1; } }
class E { static *constructor() { yield 2; } }
class F { static get constructor() { return 3; } }
console.log(typeof D.constructor, D.constructor() instanceof Promise, E.constructor().next().value, F.constructor);
