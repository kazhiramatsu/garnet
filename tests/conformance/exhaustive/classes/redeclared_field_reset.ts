// @oracle esnext
// A subclass that declares an inherited field again without a value: the field is defined again, so undefined after super() (docs/TODO.md, Session 377).
class Leaf { v = 1 }
function attempt(label: string, f: () => unknown): void {
  try { console.log(label, String(f())); } catch (e) { console.log(label, (e as Error).constructor.name, (e as Error).message); }
}
class P { child: Leaf = new Leaf(); name: string = "p"; list: number[] = [1, 2]; keep = 1; }
class T extends P { child!: Leaf; }
attempt("t", () => new T().child === undefined);
attempt("t.v", () => new T().child.v);
attempt("t keys", () => Object.keys(new T()).join());
class U extends T { name!: string; extra = 3; }
attempt("u", () => { const u = new U(); return `${u.child} ${u.name} ${u.list} ${u.extra}`; });
class V extends P { child!: Leaf; list!: number[]; constructor(l: Leaf) { super(); this.child = l; } }
attempt("v", () => { const v = new V(new Leaf()); return `${v.child.v} ${v.list}`; });
// the constructor looks before it stores
class W extends P { child!: Leaf; seen: string; constructor() { super(); this.seen = this.look(); this.child = new Leaf(); } look(): string { return String(this.child); } }
attempt("w", () => { const w = new W(); return `${w.seen} ${w.child.v}`; });
// a later initializer looks
class X extends P { child!: Leaf; after = String(this.child); constructor() { super(); this.child = new Leaf(); } }
attempt("x", () => { const x = new X(); return `${x.after} ${x.child.v}`; });
// only on one path
class Y extends P { child!: Leaf; constructor(c: boolean) { super(); if (c) this.child = new Leaf(); } }
attempt("y1", () => new Y(true).child.v);
attempt("y2", () => new Y(false).child.v);
// the parent's constructor argument
class Q { constructor(public items: number[]) {} count(): number { return this.items.length; } }
class R extends Q { items!: number[]; }
attempt("r", () => new R([1, 2]).count());
class S extends Q { declare items: number[]; }
attempt("s", () => new S([1, 2]).count());
class Z extends Q { constructor(public items: number[]) { super([9]); } }
attempt("z", () => new Z([1, 2, 3]).count());
// a class value for the parent
const Base: typeof Q = Q;
class D extends Base { items!: number[]; extra = 1; }
attempt("d", () => { const d = new D([1]); return String(d.items) + d.extra; });
class E extends Base { items: number[] = [5, 5, 5]; }
attempt("e", () => { const e = new E([1]); return e.items.length + " " + e.count(); });
class SP { static s = "a"; static t = 2; }
class SQ extends SP { static s: string; }
attempt("static", () => String(SQ.s) + SQ.t + Object.keys(SQ).join());
// from a loop, not escaping
let n = 0;
for (let i = 0; i < 3; i++) { const t = new T(); if (t.child === undefined) n++; }
console.log(n);
