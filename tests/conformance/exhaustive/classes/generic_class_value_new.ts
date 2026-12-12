// T25: the other direction of T3: `new K<string>(...)` through a class value of the generic class makes the
// generic class's instance (its layout: `a`, `b` int32), and the expression is typed with the clone Pair$string
// (every field a value): the clone's accesses read `items` where the generic class's instance has `v`.
enum Color { Red, Green, Blue }
class Pair<T> {
  a: Color = Color.Red;
  b: Color = Color.Green;
  items: number[] = [1, 2, 3];
  v: T;
  constructor(v: T) { this.v = v; }
  count(): number { return this.items.length; }
}
class Sub extends Pair<string> { constructor() { super("sub"); } }
class Sub2 extends Sub { constructor() { super(); } }
const K = Pair;
const s = new Sub2();
const viaValue = new K<string>("a string of more than a few units");
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
console.log(attempt(() => s.count()), attempt(() => viaValue.count()), attempt(() => viaValue.items.length), attempt(() => viaValue.v));
