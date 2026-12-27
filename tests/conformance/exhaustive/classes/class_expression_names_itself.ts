// The name of a class expression is a binding inside it, also where the class is made at run time (here it extends a
// value) and stands in a module's own code: its methods read undefined there.
const Held = class { b = "b"; hello(): string { return "hello " + this.b; } };
const Two = class Inner extends Held {
  static made = 0; static make(): any { Inner.made++; return new Inner(); } static again: any = () => Inner; static { (Inner as any).marked = "yes"; }
  self(): any { return new Inner(); } later(): any { return [1].map(() => Inner)[0]; } is(x: any): boolean { return x instanceof Inner; } get k(): any { return Inner.name; } field: any = () => Inner; constructor() { super(); (Inner as any).last = this; }
};
const t: any = new Two(); console.log(t.self().hello(), t.later() === Two, t.is(new Two()), t.is({}), t.k, t.field() === Two, (Two as any).again() === Two, (Two as any).marked, Two.make().b, Two.made, (Two as any).last instanceof Two);
for (const n of [1, 2]) { const L = class Loop extends Held { override b = "n" + n; self(): any { return new Loop(); } }; console.log(new L().self().hello()); }
namespace Space { export const In = class Deep extends Held { self(): any { return new Deep(); } }; } console.log(new Space.In().self().b);
let caught = ""; try { const E = class Err extends Held { static x: any = (() => { throw new Error("e"); })(); static y(): any { return Err; } }; void E; } catch (e) { caught = (e as Error).message; } console.log(caught);
export const Out = class Name extends Held { static own(): any { return Name; } }; console.log(Out.own() === Out);
const ArrayBelow = class List extends Array<number> { static from2(): any { return List.of(1, 2); } }; console.log(ArrayBelow.from2().length, ArrayBelow.from2() instanceof ArrayBelow);
{
const One = class { f = "one"; m(): string { return this.f; } }, Two = class Inner extends One { static own(): any { return Inner; } self(): Inner { return new Inner(); } };
console.log(new One().f, new Two().self().m(), Two.own() === Two, One.name, Two.name);
}
