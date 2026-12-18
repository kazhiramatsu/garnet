// A subclass of a typed array that redefines `length`, read through the subclass's type and through the typed array's:
// the read took the view's own length from the cell and the getter never ran, silently (on main before Session 374 as
// well). In a program with such a subclass a typed array's `length` is read as a property. Session 374's review.
class MyTA extends Int32Array {
  get length(): number { return 99; }
}
function heavy(n: number): Int32Array { return new Int32Array(n); }
function len(t: Int32Array): number { const n = t.length; if (n > 2) return n; return heavy(3).length + n; }
const m = new MyTA(1);
const plain = new Int32Array(4);
let sum = 0;
for (let i = 0; i < plain.length; i++) sum += plain[i] + i;
console.log(len(m), m.length, len(plain), plain.length, sum, new MyTA(5).byteLength);
