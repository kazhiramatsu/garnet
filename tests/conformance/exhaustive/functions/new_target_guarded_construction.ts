// new.target in a constructor function with a `this` parameter, constructed at a site that calls the function's
// body directly (docs/guarded_construction_design.md): the site leaves what `new` leaves. It read undefined
// until Session 373, the reject fixture that would have shown it had gone stale.
interface Point {
  x: number;
  viaNew: boolean;
}
function Point(this: Point, x: number): void {
  this.x = x;
  this.viaNew = new.target === Point;
}
const made: Point = new (Point as any)(3);
console.log(made.x, made.viaNew);

// a plain call between two constructions finds nothing left for it
interface Tagged {
  n: number;
  kind: string;
}
function Tagged(this: Tagged, n: number): void {
  this.n = n;
  this.kind = typeof new.target;
}
function plain(): string {
  return typeof new.target;
}
const first: Tagged = new (Tagged as any)(1);
console.log(first.kind, plain());
const second: Tagged = new (Tagged as any)(2);
console.log(second.kind, plain());

// a function the constructor calls before it reads its own target
interface Outer {
  ok: boolean;
}
function Outer(this: Outer): void {
  inner();
  this.ok = new.target === Outer;
}
function inner(): void {
  if (new.target !== undefined) console.log("the target leaked into a call");
}
const outer: Outer = new (Outer as any)();
console.log(outer.ok);

// a constructor that constructs itself
interface Tree {
  depth: number;
  kids: Tree[];
  viaNew: boolean;
}
function Tree(this: Tree, depth: number): void {
  this.depth = depth;
  this.viaNew = new.target === Tree;
  this.kids = [];
  if (depth > 0) this.kids.push(new (Tree as any)(depth - 1));
}
const tree: Tree = new (Tree as any)(2);
console.log(tree.viaNew, tree.kids[0].viaNew, tree.kids[0].kids[0].viaNew, tree.kids[0].kids[0].depth);

// the callable constructor: without `new` it constructs itself
interface Callable {
  viaNew: unknown;
}
function Callable(this: Callable): Callable | void {
  if (new.target === undefined) return new (Callable as any)();
  this.viaNew = new.target === Callable;
}
const constructed: Callable = new (Callable as any)();
const called: Callable = (Callable as any)();
console.log(constructed.viaNew, called.viaNew);

// in a loop, and through a variable typed with the instance
const points: Point[] = [];
for (let i = 0; i < 4; i++) points.push(new (Point as any)(i));
console.log(points.map((p) => `${p.x}:${p.viaNew}`).join(" "));
