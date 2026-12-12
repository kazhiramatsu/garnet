// T3: a generic class and its clone are one family for the proof ("through one layout"), but their layouts differ:
// the generic class's own instantiations (as an ancestor of Sub2) tag `a`, `b` int32 (4 bytes each, packed),
// the clone Pair$string keeps every field a value (8 bytes each). A parameter typed Pair<string> is read through
// the generic class's struct, and holds the clone's instance: `items` is read where the clone has `b`.
enum Color { Red, Green, Blue }
class Pair<T> {
  a: Color = Color.Red;
  b: Color = Color.Green;
  items: number[] = [1, 2, 3];
  v: T;
  constructor(v: T) { this.v = v; }
}
class Sub extends Pair<string> { constructor() { super("sub"); } }
class Sub2 extends Sub { constructor() { super(); } }
function len(q: Pair<string>): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += q.items.length;
  return n;
}
function run(q: Pair<string>): string {
  try { return String(len(q)); } catch (e) { return (e as Error).constructor.name; }
}
const s = new Sub2();
const p = new Pair<string>("x");
console.log(run(s), run(p));
