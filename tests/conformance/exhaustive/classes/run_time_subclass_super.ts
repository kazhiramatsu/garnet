// `super.m()` of a class made at run time, where `m` reads a field: the instance has the layout of the class above it (the
// program stopped with "a foreign this").
class Base6 { name = "b"; who(): string { return this.name; } }
function mk6(n: number): string { class D extends Base6 { two(): string { return "n" + n + super.who(); } } return new D().two() + new D().who(); } console.log(mk6(3));
type Ctor<T> = new (...a: any[]) => T;
class Base { name = "b"; hello(): string { return "hello " + this.who(); } who(): string { return this.name; } get up(): string { return this.who().toUpperCase(); } }
const Loud = <T extends Ctor<Base>>(B: T) => class extends B { who(): string { return super.who() + "!"; } };
const Timed = <T extends Ctor<Base>>(B: T) => class Timed extends B { stamp = 5; get up(): string { return super.up + this.stamp; } };
class One extends Loud(Base) { } class Two extends Timed(Loud(Base)) { who(): string { return "<" + super.who() + ">"; } }
const show = (b: Base): string => b.hello() + " " + b.up; console.log(show(new Base()), show(new One()), show(new Two()), new Two().hello(), new Two().up, new One().hello());
function mk(n: number): Base { return new class extends Base { who(): string { return "n" + n; } }(); } console.log(mk(3).hello(), mk(4).up);
const list: Base[] = [new Base(), mk(1), new One()]; for (const b of list) console.log(b.who(), b.hello());
class Counter { n = 0; step(): number { return 1; } tick(): number { this.n += this.step(); return this.n; } } function by(k: number): Counter { return new (class extends Counter { step(): number { return k; } })(); } const c = by(5); let s = 0; for (let i = 0; i < 100; i++) s += c.tick(); console.log(s, new Counter().tick());
