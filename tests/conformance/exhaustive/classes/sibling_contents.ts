// Numbers inside what a sibling class's object holds, behind a cast down, an array's alias and a narrower override: what V8 reads.
class P { n = 1; } class A extends P { list: number[] = [1, 2]; o = { a: 1, in: { b: 2 } }; f = (x: number): number => x + 1; m = new Map<string, number>([["k", 1]]); t: [number, string] = [1, "t"]; d: Record<string, number> = { q: 1 }; }
class B extends P { list = ["x", true]; o = { a: null, in: { b: "s" } }; f = (x: number): any => [x]; m = new Map([["k", "v"]]); t = ["u", 2]; d = { q: {} }; }
class Any extends P { list: any = ["any"]; o: any = { a: {}, in: {} }; f: any = () => undefined; }
function t(n: string, f: () => unknown): void { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name); } }
function go(k: string, a: A): void {
  t(k + " list", () => a.list[0] + 1); t(k + " sum", () => a.list.reduce((x, y) => x + y, 0)); t(k + " o", () => a.o.a + 1); t(k + " in", () => a.o.in.b * 2); t(k + " in+", () => a.o.in.b + 2); t(k + " f", () => a.f(1) + 1); t(k + " m", () => a.m.get("k")! + 1); t(k + " t", () => a.t[0] + 1); t(k + " d", () => a.d.q + 1);
  t(k + " for", () => { let s = 0; for (const x of a.list) s += x; return s; }); t(k + " spread", () => [...a.list].map((x) => x + 1).join()); t(k + " alias", () => { const l = a.list, o = a.o; return l[1] + o.a; }); t(k + " dest", () => { const { list: [x], o: { in: { b } } } = a; return x + b; });
}
const as: A[] = [new A()]; const ps: P[] = as; ps.push(new B(), new Any()); for (const a of as) go(a.constructor.name, a);
class Visitor { visit(p: P): string { return "" + p.n; } } class Narrow extends Visitor { override visit(a: A): string { try { return "" + (a.list[0] + 1) + (a.o.a + 1); } catch (e) { return (e as Error).name; } } }
const v: Visitor = new Narrow(); console.log(v.visit(new B()), v.visit(new A()));
export {};
class P2 { n = 1; } class A2 extends P2 { o: { a: number } = { a: 1 }; items: number[] = [1]; s = "x"; b = true; f: () => number = () => 1; }
class B2 extends P2 { o = "str"; items = 7; s = 5; b = "false"; f = 3; }
class C2 extends P2 { o = { a: "q" }; items = "zz"; s = [1]; b = 0; f = () => "r"; }
class D2 extends P2 { }
function t2(n: string, f: () => unknown): void { try { console.log(n, f()); } catch (e) { console.log(n, e instanceof TypeError); } }
function go2(k: string, a: A2): void {
  t2(k + " o.a", () => a.o.a); t2(k + " o.a+1", () => a.o.a + 1); t2(k + " o", () => a.o); t2(k + " [0]", () => a.items[0]); t2(k + " [0]+1", () => a.items[0] + 1); t2(k + " items", () => a.items);
  t2(k + " s", () => a.s); t2(k + " s+", () => a.s + "y"); t2(k + " sl", () => a.s.slice(1)); t2(k + " b", () => a.b ? 1 : 2); t2(k + " !b", () => !a.b); t2(k + " f", () => a.f()); t2(k + " f+", () => a.f() + 1);
  t2(k + " of", () => { let r = 0; for (const x of a.items) r += x; return r; }); t2(k + " map", () => a.items.map((x) => x + 1).join()); t2(k + " st", () => { const old = a.o; a.o = { a: 3 }; const r = a.o.a; a.o = old; return r; });
}
go2("A", new A2()); const ps2: P2[] = [new B2(), new C2(), new D2()]; for (const p of ps2) go2(p.constructor.name, p as A2);
