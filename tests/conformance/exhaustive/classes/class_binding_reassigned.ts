// @ts-nocheck
// A class declaration whose binding the program assigns (Session 371, test262 language/statements/class/scope-name-*):
// the outer binding is a variable (`new C()` after `C = null` is a TypeError, not an instance of the old class), the
// class's own name inside it is an immutable binding of the class (a method still reads it, an assignment to it is a
// TypeError).
class C { method() { return C; } modify() { C = null; } }
const cls = C;
C = null;
console.log(C, cls.prototype.method() === cls);
try { cls.prototype.modify(); console.log("assigned"); } catch (e) { console.log(e.constructor.name, typeof cls.prototype.method()); }
class D { static make() { return new D(); } }
const DD = D;
D = function () { this.fake = true; };
console.log(DD.make() instanceof DD, new D().fake);
try { class E {} E = 1; new E(); } catch (e) { console.log(e.constructor.name); }
export class F { static self() { return F; } }
const FF = F;
F = undefined;
console.log(FF.self() === FF, F);
