// A getter and a setter reached through an interface, an `any` and a changed prototype: the cached accessor of the
// instance's class gives way to a later definition, an own property and a frozen instance.
interface Node1 { kind: string; readonly text: string; parent?: Node1 }
class Id implements Node1 { kind = "id"; parent?: Node1; constructor(n: string) { this.nm = n; } nm: string; get text() { return this.nm; } }
class Bin implements Node1 { kind = "bin"; l: Node1; r: Node1; constructor(l: Node1, r: Node1) { this.l = l; this.r = r; l.parent = this; r.parent = this; } get text(): string { return `(${this.l.text}+${this.r.text})`; } }
{
  const lit: Node1 = { kind: "lit", text: "7" }; const t: Node1 = new Bin(new Bin(new Id("a"), lit), new Id("b"));
  console.log(t.text, lit.parent?.text, lit.parent?.parent?.text); const all: Node1[] = [t, lit, new Id("z")];
  console.log(all.map((x) => x.text + x.kind), all.find((x) => x.text === "z")?.kind); Object.defineProperty(Id.prototype, "text", { get() { return "ID"; } });
  console.log(t.text);
}
interface S2x { v: number }
class A2x implements S2x { h: number[] = []; get v() { return this.h.length; } set v(n: number) { this.h.push(n); } }
class B2x extends A2x { get v() { return super.v * 10; } set v(n: number) { super.v = n + 1; } }
class C2x implements S2x { v = 5; }
class D2x extends A2x { get v() { return -1; } }
{
  const go = (o: S2x) => { try { for (let i = 0; i < 3; i++) o.v = i; } catch (e) { console.log((e as Error).message); } return o.v; };
  for (const o of [new A2x(), new B2x(), new C2x(), new D2x(), { v: 1 }, Object.freeze(new C2x()), Object.freeze(new A2x())]) console.log(go(o), (o as A2x).h);
  Object.defineProperty(A2x.prototype, "v", { get() { return "new"; }, set(x) { console.log("set", x); } });
  for (const o of [new A2x(), new B2x(), new C2x()]) console.log(go(o));
}
interface Sh3x { readonly area: number }
class Sq3x implements Sh3x { n: number; constructor(n: number) { this.n = n; } get area() { return this.n * this.n; } }
class Re3x implements Sh3x { a = 2; b = 3; get area() { return this.a * this.b; } }
{
  const ss: Sh3x[] = [new Sq3x(2), new Re3x()]; let s = 0; for (let i = 0; i < 3000; i++) s += ss[i & 1].area;
  console.log(s);
}
