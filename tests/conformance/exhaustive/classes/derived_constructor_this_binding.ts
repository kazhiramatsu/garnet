// @oracle esnext
// @ts-nocheck
// A derived constructor's `this` is bound when super() returns (Session 371, test262 language/statements/class/
// subclass/*, definition/this-access-restriction): a constructor that ends or returns before any super() is a
// ReferenceError, so is `this` in super()'s own arguments and a `super.m()` before it; a derived constructor's return
// of a primitive other than undefined is a TypeError of the construction, which a catch of the constructor's own does
// not see; a Symbol is no object to return.
const t = (name, f) => { try { const r = f(); console.log(name, "ok", r === undefined ? "" : r); } catch (e) { console.log(name, e.constructor.name); } };
class Base { constructor(a) { this.a = a; } method() { return 1; } }
t("no super", () => { class C extends Base { constructor() {} } new C(); });
t("no super, Error base", () => { class E extends TypeError { constructor() {} } new E(); });
t("super(this)", () => { class C extends Base { constructor() { super(this); } } new C(); });
t("super(this.x)", () => { class C extends Base { constructor() { super(this.x); } } new C(); });
t("super(super.m())", () => { class C extends Base { constructor() { super(super.method()); } } new C(); });
t("super.m() before", () => { class C extends Base { constructor() { super.method(); super(1); } } new C(); });
t("return before super", () => { class C extends Base { constructor(c) { if (c) return; super(1); } } new C(true); });
t("super then this", () => { class C extends Base { constructor() { super(5); this.b = this.a + 1; } } return new C().b; });
t("super in both branches", () => { class C extends Base { constructor(c) { if (c) { super(1); } else { super(2); } } } return new C(false).a; });
t("super through an arrow", () => { class C extends Base { constructor() { const f = () => super(7); f(); } } return new C().a; });
t("return a Symbol", () => { class D extends Base { constructor() { super(); return Symbol(); } } new D(); });
t("return 0 in a try", () => { class D extends class {} { constructor() { super(); try { return 0; } catch (e) { return; } } } new D(); });
t("return 0, super in the catch", () => { class D extends class {} { constructor() { try { return 0; } catch (e) { super(); } } } new D(); });
t("return an object", () => { class D extends class {} { constructor() { super(); return { o: 1 }; } } return new D().o; });
const iter = { [Symbol.iterator]() { return this; }, next() { return { done: false }; }, return() { throw new RangeError("from return()"); } };
t("return 0 in a for..of", () => { class D extends class {} { constructor() { super(); for (const k of iter) return 0; } } new D(); });
