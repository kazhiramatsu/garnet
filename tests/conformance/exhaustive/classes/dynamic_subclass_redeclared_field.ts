// @oracle esnext
// T11: a root's array field redeclared, shadowed or re-stored by what is below it.
const none: number[][] = [];
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name); }
}
class P {
  items: number[] = [1, 2, 3];
  count(): number { let n = 0; for (let i = 0; i < 1; i++) n += this.items.length; return n; }
}
// 1. a parameter property of the root's name in a subclass
class B1 extends P { constructor(public items: number[]) { super(); } }
// 2. a redeclaration with an initializer read from an array's hole
class B2 extends P { items: number[] = none[0]; }
// 3. a redeclaration without an initializer (V8, class fields defined: undefined after super())
class B3 extends P { items!: number[]; }
// 4. a tuple-typed redeclaration
class B4 extends P { items: [number, number] = [8, 9]; }
// 5. a class value for a base: a dynamic subclass that redeclares the field
const Base: typeof P = P;
class D5 extends Base { items: number[] = [5, 5, 5, 5, 5]; }
class D6 extends Base { items!: number[]; extra: number = 1; }
function countOf(p: P): number { let n = 0; for (let i = 0; i < 1; i++) n += p.items.length; return n; }
attempt("1", () => { const b = new B1(none[0]); return b.count() + " " + countOf(b); });
attempt("1b", () => { const b = new B1([4]); return b.count() + " " + countOf(b); });
attempt("2", () => { const b = new B2(); return b.count() + " " + countOf(b); });
attempt("3", () => { const b = new B3(); return b.count() + " " + countOf(b); });
attempt("4", () => { const b = new B4(); return b.count() + " " + countOf(b); });
attempt("5", () => { const d = new D5(); return d.count() + " " + countOf(d) + " " + d.items.length; });
attempt("6", () => { const d = new D6(); return d.count() + " " + countOf(d); });
attempt("root", () => new P().count());
