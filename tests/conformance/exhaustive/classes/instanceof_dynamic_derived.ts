// An instance of a class made at run time over a static class (`class Definition extends P {}` with P a
// value), and `Reflect.construct(Base, args, Sub)`: both are behind Base's prototype with a class word of
// their own. The interval alone answered false for the first.
class Base { x: number = 1; constructor(public tag: string) {} hello(): string { return "hi " + this.tag + this.x; } }
class Sub extends Base { y: number[] = []; constructor() { super("s"); } }
function mk(P: any): any { return class Definition extends P {}; }
const D = mk(Base);
const b = new D("q");
console.log(b instanceof Base, b.hello());
const s = new Sub();
console.log(s.hello(), s.y.length);
console.log(Reflect.construct(Base, ["r"], Sub) instanceof Sub);
