// G3: the family of a specialization clone is found by name (`split_once('$')`, `by_name`): a generic class whose
// own name has a `$` is not found, so a store through the clone's type is no store of the generic class's field
const none: number[][] = [];
class Box$<T> {
  items: T[] = [];
  self(): Box$<T> { return this; }
  len(): number { return this.items.length; }
}
class Sub extends Box$<number> {}
class Sub2 extends Sub {}
const s = new Sub2();
const b = new Box$<number>();
b.items = none[0];
console.log(s.len());
try { console.log(b.self().len()); } catch (e) { console.log("caught", e instanceof TypeError); }
