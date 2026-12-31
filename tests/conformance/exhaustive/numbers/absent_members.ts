// What can stand behind a class type is what has the class's members: an object literal, another class's instance, a
// subclass's, and not where a member is private.
const m = new Map<string, number>([["a", 1]]);
class Hidden {
  n: number;
  private k = 2;
  constructor(n: number) { this.n = n; }
  sum(): number { return this.k + this.n; }
}
class Optional {
  n: number;
  tag?: string;
  constructor(n: number) { this.n = n; }
}
class Named {
  n: number;
  m: string;
  constructor(n: number) { this.n = n; this.m = "m"; }
  toString(): string { return this.m; }
}
class Asserted {
  n: number;
  other: number;
  constructor(n: number) { this.n = n; this.other = n; }
}
class Base {
  n: number;
  constructor(n: number) { this.n = n; }
}
class Derived extends Base {
  constructor(n: number, readonly more: string) { super(n); }
}
class Method {
  n: number;
  constructor(n: number) { this.n = n; }
  run(): string { return "run " + this.n; }
}
const show = (n: number): string => `${n} ${typeof n} ${n === undefined}`;
function hidden(x: Hidden): string { return show(x.n); }
function optional(x: Optional): string { return show(x.n); }
function named(x: Named): string { return show(x.n); }
function asserted(x: Asserted): string { return show(x.n) + " " + show(x.other); }
function base(x: Base): string { return show(x.n); }
function method(x: Method): string { return show(x.n) + " " + x.run(); }
console.log(1, hidden(new Hidden(1)), new Hidden(2).sum());
console.log(2, optional(new Optional(1)), optional({ n: m.get("b")! }), optional(new Named(2)));
console.log(3, named(new Named(1)), named({ n: m.get("c")!, m: "q" }));
console.log(4, asserted(new Asserted(1)), asserted({ n: m.get("d")! } as Asserted));
console.log(5, base(new Base(1)), base(new Derived(m.get("e")!, "e")), base(new Named(3)));
console.log(6, method(new Method(1)), method({ n: m.get("f")!, run() { return "literal " + this.n; } }));
const spread = { ...new Optional(4), n: m.get("g")! };
const later: { n: number; m?: string } = { n: m.get("h")! };
later.m = "later";
console.log(7, optional(spread), named(later as Named), show(later.n));
const made: Record<string, number> = {};
made["n"] = m.get("i")!;
console.log(8, optional(made as unknown as Optional), show(made.n));
class Whole {
  constructor(readonly p: number, readonly q: number) { }
}
class Part extends Whole {
  r = 1;
}
function part(x: Part): string { return show(x.p) + " " + show(x.q) + " " + show(x.r); }
console.log(9, part(new Part(1, 2)), part({ p: 3 } as Part), part({} as unknown as Part));
// An object of another type asserted to be an instance lacks what it lacks.
class Loaded {
  size: number;
  constructor(size: number) { this.size = size; }
}
function load<T>(s: string): T { return JSON.parse(s) as T; }
const loaded: Loaded[] = [new Loaded(1), JSON.parse("{}") as Loaded, load<Loaded>('{"size":2}'), load<Loaded>("{}")];
for (const x of loaded) console.log(10, x.size, x.size + 1, x.size === undefined);
// One object under two types: what is stored through one is read through the other.
class Twin {
  x: number;
  constructor(x: number) { this.x = x; }
}
class Wider {
  x: number;
  y = "y";
  constructor(x: number) { this.x = x; }
}
class Narrow extends Twin {
  z = 1;
}
class Partial2 {
  x: number;
  w?: number;
  constructor(x: number) { this.x = x; }
}
function put(p: Twin, k: string): void { p.x = m.get(k)!; }
function ofWider(q: Wider): string { return show(q.x); }
function ofNarrow(q: Narrow): string { return show(q.x); }
function ofPartial(q: Partial2): string { return show(q.x); }
const wider = new Wider(1.5), narrow = new Narrow(1.5), plain = { x: 1.5, y: "plain" };
for (const p of [wider, narrow, plain]) put(p, "none");
console.log(11, show(wider.x), show(narrow.x), show(plain.x), wider.y, narrow, plain);
console.log(12, ofWider(wider), ofWider(plain), ofNarrow(narrow), ofPartial(wider), ofPartial(plain), ofPartial(new Partial2(2.5)));
// A class made at run time stores through its `this` what the class it extends reads, and hands it what it is given.
class Ground {
  n: number;
  k: number;
  constructor(n: number, k: number) { this.n = n; this.k = k; }
  text(): string { return show(this.n) + " " + show(this.k); }
}
function mixed<T extends new (...a: any[]) => Ground>(B: T) {
  return class extends B {
    put(k: string): void { this.n = m.get(k)!; }
    get id(): number { return m.get("none")!; }
  };
}
const Mixed = mixed(Ground);
class Over extends Mixed {
  constructor(q: number) { super(...([q] as unknown as [number, number])); }
}
const over = new Over(1.5);
console.log(13, over.text(), over.id, new Ground(1, 2).text());
over.put("none");
console.log(14, over.text(), over.n);
