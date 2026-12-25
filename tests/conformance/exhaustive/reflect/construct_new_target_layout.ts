// @oracle esnext
// Reflect.construct under another new.target: the instance has one class's fields behind another's prototype.
class Leaf { v = 1 }
class A { a = 1 }
class B extends A { child = new Leaf(); n = 5; get() { return this.child.v } num() { return this.child.v + 1; } put() { this.n = 9; return this.n; } }
class C { x = "x"; y = 2; show() { return this.x + this.y; } }
class E {}
class F extends E { z = [1, 2]; len() { return this.z.length; } }
function attempt(label: string, f: () => unknown): void {
  try { console.log(label, String(f())); } catch (e) { console.log(label, (e as Error).constructor.name, (e as Error).message); }
}
function readB(b: B): number { return b.child.v; }
attempt("own", () => new B().get() + new C().show() + new F().len());
const x = Reflect.construct(A, [], B);
console.log(x instanceof B, x instanceof A, Object.keys(x).join());
if (x instanceof B) {
  attempt("x.get", () => x.get());
  attempt("x.child", () => x.child);
  attempt("readB", () => readB(x));
  attempt("put", () => x.put() + " " + Object.keys(x).join());
}
const y: C = Reflect.construct(A, [], C) as unknown as C;
attempt("y.show", () => y.show());
attempt("y.x", () => y.x);
const z: F = Reflect.construct(E, [], F) as unknown as F;
attempt("z.len", () => z.len());
const w: A = Reflect.construct(B, [], A) as unknown as A;
attempt("w", () => w.a + " " + (w instanceof B) + " " + Object.keys(w).join());
function Old(this: any) { this.q = 1; }
const o: C = Reflect.construct(Old, [], C) as unknown as C;
attempt("o.show", () => o.show());
const m: C = Reflect.construct(Map, [], C) as unknown as C;
attempt("m.show", () => m.show());
const same = Reflect.construct(B, [], B);
attempt("same", () => same.get() + same.num());
