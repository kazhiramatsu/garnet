// A field of a subclass over a method of its parent is what the parent's own `this.m()` calls.
class Own { m(): string { return "Own"; } run(): string { return this.m(); } }
class F extends Own { m = (): string => "field"; } class G extends F { } class H extends Own { m(): string { return "H"; } }
const go = (o: Own): string => o.run() + o.m(); const all: Own[] = [new Own(), new F(), new G(), new H()];
console.log(all.map(go).join(), new F().m(), new G().m(), all.map((o) => o.m()).join());
abstract class A { abstract m(n: number): number; twice(n: number): number { return this.m(n) * 2; } }
class B extends A { m = (n: number): number => n + 1; } class C extends A { m(n: number): number { return n + 2; } }
console.log(new B().twice(1), new C().twice(1), [new B(), new C()].map((a: A) => a.m(5)).join());
interface P { m(): string; } class Q extends Own implements P { constructor(public m: () => string) { super(); } } console.log(new Q(() => "param").run());
class S0 { s(): string { return "S0"; } t(): string { return this.s() + this.u; } get u(): string { return "u0"; } } class S1 extends S0 { s = (): string => "S1" + super.s(); } console.log(new S1().t());
const un: Own = new F(); const f = un.m; console.log(f());
