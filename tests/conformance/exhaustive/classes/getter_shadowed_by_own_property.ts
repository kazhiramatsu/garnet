// An own data property defined on an instance over its class's getter (`Object.defineProperty(inst, "label",
// { value })`): reads of `label` answer the own property. The typed read called the prototype's getter directly (by
// the method key; the own property is under the field key), through the instance's type and the base's, silently, on
// main before Session 374 as well. Session 374's review.
class Shape {
  w = 2;
  get label(): string { return "shape" + this.w; }
}
class Sq extends Shape { constructor(s: number) { super(); this.w = s; } }
function name(s: Shape): string { return s.label; }
const a = new Sq(6);
Object.defineProperty(a, "label", { value: "own-label" });
console.log(name(a), a.label, name(new Sq(1)), new Sq(2).label, name(new Shape()));
