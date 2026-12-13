// The meta-properties in typed code: new.target in a function called with and without new, in a class
// constructor reached through a subclass, in an arrow function that closes over it; import.meta's shape.
// (Reject fixtures until both landed; the untyped coverage is functions/new_target_import_meta.)
export {};

function Constructor(this: { createdByNew: boolean }): void {
  this.createdByNew = new.target !== undefined;
}
console.log(new (Constructor as any)().createdByNew);

function calledHow(): string {
  return new.target === undefined ? "call" : "new";
}
console.log(calledHow(), typeof new (calledHow as any)());

class Base {
  readonly made: string;
  readonly sameInArrow: boolean;
  constructor() {
    this.made = new.target.name;
    const inArrow = () => new.target;
    this.sameInArrow = inArrow() === new.target;
  }
}
class Derived extends Base {}
const base = new Base();
const derived = new Derived();
console.log(base.made, derived.made, base.sameInArrow, derived.sameInArrow);

abstract class Shape {
  constructor() {
    if (new.target === Shape) throw new TypeError("Shape is abstract");
  }
  abstract area(): number;
}
class Square extends Shape {
  constructor(readonly side: number) {
    super();
  }
  area(): number {
    return this.side * this.side;
  }
}
console.log(new Square(3).area());

const meta = import.meta;
console.log(typeof meta, meta === import.meta, typeof meta.url, meta.url.startsWith("file://"));
