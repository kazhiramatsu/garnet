// A class that is made at run time (it takes a local of the function around it) overrides a member of a class of the program:
// the parent's own methods, static methods and constructor find the override, as a value typed as the parent does. Each way has
// its own classes, for what the compiler knows of one hierarchy it does not know of another.
console.log("way 1");
class B_1 { constructor() { this.init(); } init(): void { console.log("B.init"); } run(): void { this.init(); } }
function f_1(k: string): void { class D_1 extends B_1 { init(): void { console.log("D.init", k); } } const d = new D_1(); d.run(); }
f_1("x");
console.log("way 2");
class A_2 { hi(): string { return "A.hi"; } say(): string { return this.hi(); } }
class B_2 extends A_2 { }
function f_2(k: string): string { class D_2 extends B_2 { hi(): string { return "D.hi" + k; } } return new D_2().say(); }
console.log(f_2("x"));
console.log("way 3");
class A_3 { get v(): string { return "A.v"; } say(): string { return this.v; } }
function f_3(k: string): string { class D_3 extends A_3 { get v(): string { return "D.v" + k; } } return new D_3().say(); }
console.log(f_3("x"));
console.log("way 4");
abstract class A_4 { abstract hi(): string; say(): string { return this.hi(); } }
class C_4 extends A_4 { hi(): string { return "C"; } }
function f_4(k: string): string { const d = new (class extends A_4 { hi(): string { return "D.hi" + k; } })(); return d.say() + new C_4().say(); }
console.log(f_4("x"));
console.log("way 5");
class A_5 { n = 1; hi(): number { return this.n; } } const use_5 = (a: A_5): number => a.hi() + a.n;
function f_5(k: number): number { class D_5 extends A_5 { n = k; hi(): number { return this.n * 10; } } const d = new D_5(); return use_5(d); }
console.log(f_5(2), use_5(new A_5()));
console.log("way 6");
class A_6 { static tag(): string { return "A"; } static make(): string { return "made " + this.tag(); } static get kind(): string { return "k" + this.tag(); } }
function f_6(k: string): string { class D_6 extends A_6 { static tag(): string { return "D" + k; } } return D_6.make() + D_6.kind; }
console.log(f_6("x"), A_6.make());
console.log("way 7");
class A_7 { hi(): string { return "A"; } } class B_7 extends A_7 { say(): string { return this.hi(); } } class B2_7 extends B_7 { hi(): string { return "B2"; } }
function f_7(k: string): string { class D_7 extends B2_7 { hi(): string { return super.hi() + k; } } class E_7 extends D_7 { hi(): string { return "E" + super.hi(); } } const show = (b: B_7): string => b.say(); return new D_7().say() + new E_7().say() + show(new D_7()); }
console.log(f_7("x"), new B_7().say(), new B2_7().say());
console.log("way 8");
class A_8 { static get kind(): string { return "A"; } static name2(): string { return this.kind; } set w(v: number) { console.log("A.w", v); } put(v: number): void { this.w = v; } get both(): string { return "A.both"; } show(): string { return this.both; } }
function f_8(k: string): void { class D_8 extends A_8 { static get kind(): string { return "D" + k; } set w(v: number) { console.log("D.w", v, k); } get both(): string { return super.both + k; } } console.log(D_8.name2(), D_8.kind); new D_8().put(3); console.log(new D_8().show(), new A_8().show()); }
f_8("x"); new A_8().put(4); console.log(A_8.name2());
class F1_8 { h = (): string => "F1"; go(): string { return this.h(); } } function g(k: string): string { class F2_8 extends F1_8 { h = (): string => "F2" + k; } return new F2_8().go(); } console.log(g("z"), new F1_8().go());
abstract class T_8 { abstract get v(): string; say(): string { return this.v; } } class T1_8 extends T_8 { get v(): string { return "T1"; } } function h(k: string): string { class T2_8 extends T_8 { get v(): string { return "T2" + k; } } return new T2_8().say() + new T1_8().say(); } console.log(h("y"));
