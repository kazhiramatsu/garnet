// The ways to call a method that a field of a subclass stands over: of a generic class, destructured, as a template text, optional.
class G<T> { x: T; constructor(x: T) { this.x = x; } m(): T { return this.x; } go(): T { return this.m(); } }
class G1 extends G<number> { m = (): number => 7; } class G2 extends G<string> { m(): string { return "s" + this.x; } } console.log(new G1(1).go(), new G2("q").go(), new G(true).go());
class P { m(): string { return "P"; } go(): string { return this.m(); } } class Q extends P { m = (): string => "Qf"; } class R extends Q { m2(): string { return this.m(); } } console.log(new R().go(), new R().m());
class V { handle(): string { return "V"; } run(): string { const { handle } = this; return handle.call(this); } cb(): (() => string) { return this.handle; } } class W extends V { handle = (): string => "W"; } console.log(new W().run(), new W().cb()(), new V().run());
class X { m?(): string; go(): string { return this.m ? this.m() : "none"; } } class Y extends X { m(): string { return "Y"; } } class Z extends X { m = (): string => "Z"; } console.log(new X().go(), new Y().go(), new Z().go());
class Aa { toString(): string { return "Aa"; } s(): string { return `${this}` + String(this); } } class Ab extends Aa { toString = (): string => "Ab"; } console.log(new Aa().s(), new Ab().s(), "" + new Ab());
class It { *[Symbol.iterator](): Generator<number> { yield 1; } } class Iu extends It { *[Symbol.iterator](): Generator<number> { yield 2; } } console.log([...new It()], [...new Iu()]);
