// `super.x = v` in a static method of a typed class: the parent's static setter runs with the receiver, a
// property the parents lack becomes the receiver's own, a parent's data property is shadowed, a getter alone
// or the receiver's own accessor make it a TypeError. Through Object.setPrototypeOf the class's new [[Prototype]]
// is where `super` goes.
class A {
  static log: string[] = [];
  static set v(x: number) { A.log.push(`A.v=${x} ${this === B}`); }
  static get g(): number { return 1; }
  static own = 1;
}
class B extends A {
  static set mine(x: number) { A.log.push(`B.mine=${x}`); }
  static m(): void {
    super.v = 5;
    // @ts-ignore: no parent declares `w`
    super.w = 6;
    // @ts-ignore: a getter alone
    try { super.g = 1; A.log.push("no throw"); } catch (e) { A.log.push(`getter only: ${e instanceof TypeError}`); }
    super.own = 9;
  }
  static n(): void {
    // @ts-ignore: `mine` is B's own accessor, no parent's
    try { super.mine = 1; A.log.push("no throw"); } catch (e) { A.log.push(`own accessor: ${e instanceof TypeError}`); }
  }
}
B.m();
B.n();
console.log(A.log.join(" | "));
console.log((B as any).w, (A as any).w, B.own, A.own, Object.getOwnPropertyNames(B).sort().join());
// a parent without statics: `super` is a function's chain; the property is the receiver's, never Function.prototype's
class P0 {}
class Q0 extends P0 {
  static w(): void {
    // @ts-ignore: no parent declares `z`
    super.z = 3;
  }
}
Q0.w();
console.log((Q0 as any).z, "z" in Function.prototype, Object.getOwnPropertyNames(Q0).includes("z"));
const target = function () {};
const recv: any = {};
console.log(Reflect.set(target, "k", 1, recv), recv.k, (target as any).k, "k" in Function.prototype);
const P = { set v(x: number) { console.log("P.v", x); }, y: 4 };
Object.setPrototypeOf(B, P);
B.m();
console.log((B as any).y, (B as any).w, Object.getPrototypeOf(B) === P);
