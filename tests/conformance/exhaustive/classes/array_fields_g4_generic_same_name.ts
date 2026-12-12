// G4: the family of a specialization clone is found by the generic class's name (`by_name`): two classes of one
// name (two scopes here; two modules in a program of several) give the clone the wrong family
const none: number[][] = [];
class Box<T> {
  items: T[] = [];
  self(): Box<T> { return this; }
  len(): number { return this.items.length; }
}
class Sub extends Box<number> {}
class Sub2 extends Sub {}
const s = new Sub2();
const b = new Box<number>();
b.items = none[0];
function other(): number {
  class Box { n: number = 1; }
  return new Box().n;
}
console.log(s.len(), other());
try { console.log(b.self().len()); } catch (e) { console.log("caught", e instanceof TypeError); }
