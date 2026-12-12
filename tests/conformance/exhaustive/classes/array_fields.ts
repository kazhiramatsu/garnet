// A class field declared an array, into which every store the program shows stores one, is read without
// the test of its kind (docs/receiver_proofs_design.md, "Array fields"): with no test at all where the
// field is stored before anything can see the instance, with the object test where it may still be
// undefined. Fields stored first, late, under a condition, by a method, read before their store, seen by a
// parent's constructor before the child's initializer ran; fields that lose their proof to a parameter or a
// method's result; arrays replaced, shared, nested; the class as a value.
function attempt(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    return (e as Error).constructor.name + ": " + (e as Error).message;
  }
}
// stored first by its initializer: an array whenever it is read
class Bag {
  items: number[] = [];
  pair: [number, string] = [0, "z"];
  grid: number[][] = [];
  add(n: number): number {
    this.items.push(n);
    return this.items.length;
  }
  total(): number {
    let t = 0;
    for (let i = 0; i < this.items.length; i++) t += this.items[i]!;
    for (const row of this.grid) for (const x of row) t += x * 100;
    return t + this.pair[0];
  }
  put(i: number, n: number): void {
    this.items[i] = n;
  }
  restart(): void {
    this.items = [];
    this.grid = [[1], [2, 3]];
    this.pair = [5, "p"];
  }
  takeFrom(other: Bag): void {
    this.items = other.items;
  }
  get list(): number[] {
    return this.items;
  }
  last(): number | undefined {
    const xs = this.list;
    return xs[xs.length - 1];
  }
}
const bag = new Bag();
console.log(bag.add(3), bag.add(4), bag.total(), bag.items.length, bag.last(), bag.list.length);
bag.put(5, 9);
console.log(bag.items.length, bag.items[2], 4 in bag.items, bag.total());
bag.restart();
console.log(bag.total(), bag.items.length, bag.grid.length, bag.pair[1], bag.last());
const other = new Bag();
other.add(7);
bag.takeFrom(other);
other.add(8);
console.log(bag.total(), bag.items === other.items, bag.last());
Object.freeze(other.items);
console.log(attempt(() => bag.add(1)), attempt(() => bag.put(0, 1)), bag.total());
// the class as a value
const K = Bag;
const made = new K();
console.log(made.add(2), made.total(), made instanceof Bag);
// an array or undefined: the read keeps its object test
class Memo {
  cache: string[] | undefined = undefined;
  hits: string[] | null = null;
  note(s: string): number {
    if (this.cache === undefined) this.cache = [];
    this.cache.push(s);
    return this.cache.length;
  }
  count(): number {
    return this.cache!.length;
  }
  firstHit(): string {
    return this.hits![0]!;
  }
  forget(): void {
    this.cache = undefined;
    this.hits = null;
  }
  remember(): void {
    this.hits = ["h"];
  }
}
const memo = new Memo();
console.log(attempt(() => memo.count()), attempt(() => memo.firstHit()));
console.log(memo.note("a"), memo.note("b"), memo.count());
memo.remember();
console.log(memo.firstHit());
memo.forget();
console.log(attempt(() => memo.count()), attempt(() => memo.firstHit()), attempt(() => memo.cache!.push("x")), attempt(() => (memo.hits![1] = "y")));
// stored late: the instance is seen before the store
const seen: Late[] = [];
class Late {
  rows: number[];
  constructor() {
    seen.push(this);
    console.log(attempt(() => seen[0]!.count()));
    this.rows = [1, 2];
  }
  count(): number {
    return this.rows.length;
  }
}
console.log(new Late().count(), seen[0]!.rows[1]);
// read by the constructor before its store, stored under a condition, stored by a method
class Self {
  xs!: number[];
  ys: number[];
  zs!: number[];
  constructor(c: boolean) {
    console.log(this.xs === undefined, attempt(() => this.xs.length));
    this.xs = [3];
    if (c) this.ys = [1];
    else this.ys = [2, 3];
    this.fill();
  }
  fill(): void {
    this.zs = [this.xs.length, this.ys.length];
  }
  sizes(): string {
    return this.xs.length + "/" + this.ys.length + "/" + this.zs.length + "/" + this.zs[1];
  }
}
console.log(new Self(true).sizes(), new Self(false).sizes());
// a parent's constructor shows the instance before the child's initializer ran
class Base {
  constructor() {
    this.describe();
  }
  describe(): void {}
}
class Child extends Base {
  tags: string[] = ["a", "b"];
  describe(): void {
    console.log(attempt(() => this.tags.length));
  }
}
const child = new Child();
child.describe();
// a field that takes a parameter or a method's result is proved nothing of
class Holder {
  xs: number[];
  ys: number[] = [];
  constructor(xs: number[]) {
    this.xs = xs;
  }
  refill(from: number[]): void {
    this.ys = from.filter((n) => n > 1);
  }
  sum(): number {
    let t = 0;
    for (let i = 0; i < this.xs.length; i++) t += this.xs[i]!;
    for (let i = 0; i < this.ys.length; i++) t += this.ys[i]! * 10;
    return t;
  }
}
const holder = new Holder([1, 2, 3]);
holder.refill([1, 2, 3]);
console.log(holder.sum(), holder.xs.length, holder.ys.length);
// a class with a subclass: the field is the parent's, the instances both
class Shelf {
  books: string[] = [];
  shelve(b: string): number {
    this.books.push(b);
    return this.books.length;
  }
}
class TallShelf extends Shelf {
  extra: string[] = ["top"];
  all(): string {
    return this.books.concat(this.extra).join(",");
  }
}
const tall = new TallShelf();
console.log(tall.shelve("x"), new Shelf().shelve("y"), tall.all(), tall.extra.length);
// holes, growth and a length cut on a proven field
class Sparse {
  slots: (number | undefined)[] = [];
  set(i: number, n: number): void {
    this.slots[i] = n;
  }
  show(): string {
    const out: string[] = [];
    for (let i = 0; i < this.slots.length; i++) out.push(i in this.slots ? String(this.slots[i]) : "_");
    return out.join("");
  }
  cut(n: number): void {
    this.slots.length = n;
  }
}
const sparse = new Sparse();
sparse.set(3, 7);
sparse.set(0, 1);
console.log(sparse.show(), sparse.slots.length);
sparse.cut(2);
sparse.set(40, 2);
console.log(sparse.show().length, sparse.slots[40], sparse.slots[39]);
