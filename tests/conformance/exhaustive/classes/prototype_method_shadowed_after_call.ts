// A method put on a subclass's prototype after a call site has called the inherited one on the subclass's instances
// (`Tri.prototype.area = f`, `Object.defineProperty(Sq.prototype, "area", { value })`): the site calls the new method.
// The method caches checked the shape of the prototype that held the method they found, and nothing between: they kept
// calling the inherited method, silently, on main before Session 374 as well. Session 374's review.
class Shape {
  w = 2; h = 3;
  area(): number { return this.w * this.h; }
  describe(): string { return "shape"; }
}
class Tri extends Shape { constructor(s: number) { super(); this.w = s; this.h = s; } }
class Sq extends Shape { constructor(s: number) { super(); this.w = s; this.h = s; } }
function measure(s: Shape, k: number): number {
  const a = s.area();
  if (a > k) return a;
  return -1;
}
function describe(s: Shape): string { return s.describe(); }
console.log(measure(new Tri(2), 1), measure(new Sq(2), 1), describe(new Tri(1)), describe(new Sq(1)));
(Tri.prototype as any).area = function (this: Tri) { return 55; };
Object.defineProperty(Sq.prototype, "area", { value: function (this: Sq) { return 77; }, configurable: true });
(Tri.prototype as any).describe = function () { return "tri"; };
console.log(measure(new Tri(2), 5), measure(new Sq(2), 5), new Tri(2).area(), new Sq(2).area(), describe(new Tri(1)), describe(new Sq(1)));
console.log(measure(new Shape(), 1), describe(new Shape()));
