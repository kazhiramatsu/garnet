// A class's instance typed as another class through a function type, without a cast: a function that
// returns a B is a function that returns an A where B has A's members, and a function that takes an A is
// one that takes a B. A typed field access is an offset in the class's layout, so the A-typed code read
// another field of the B (silent wrong values); the exporter's structural flows now follow a function
// type's signatures, a function-typed property's and a method's, and what an array's alias writes into it.
class A {
  items: number[] = [1, 2];
  tag(): string {
    return "A" + this.items.length;
  }
}
class B {
  extra: number[] = [9, 9, 9];
  items: number[] = [5];
  tag(): string {
    return "B" + this.extra.length + this.items.length;
  }
}
// a result read as an A, a parameter that receives a B
const mk: () => A = (): B => new B();
const take: (x: B) => number = (a: A): number => a.items.length;
console.log(new A().items.length, mk().items.length, take(new B()), mk().tag());
// through a callback parameter
function each(xs: B[], f: (x: B) => string): string {
  let s = "";
  for (const x of xs) s += f(x);
  return s;
}
function describeA(a: A): string {
  return a.tag() + ":" + a.items.join("");
}
console.log(each([new B(), new B()], describeA));
// a function-typed property, and a method of an interface
class C {
  first: string[] = ["c1"];
  second: string[] = ["c2", "c3"];
}
class D {
  second: string[] = ["d2"];
  first: string[] = ["d1", "d0"];
}
const makers: { make: () => C; read: (c: D) => number } = {
  make: (): D => new D(),
  read: (c: C): number => c.first.length * 10 + c.second.length,
};
console.log(makers.make().first.join(), makers.read(new D()));
interface Source {
  next(): C;
  feed(d: D): string;
}
const source: Source = {
  next(): D {
    return new D();
  },
  feed(c: C): string {
    return c.first[0] + c.second[0];
  },
};
console.log(source.next().second.join(), source.feed(new D()));
// a function that returns a function
class E {
  n: number = 1;
  list: string[] = ["e"];
}
class F {
  list: string[] = ["f", "g"];
  n: number = 2;
}
const deep: () => () => E = () => (): F => new F();
console.log(deep()().list.length, deep()().n);
// what an array's alias writes into it
class G {
  ids: number[] = [1];
  name: string = "g";
}
class H {
  name: string = "h";
  ids: number[] = [2, 3];
  more: number = 7;
}
const hs: H[] = [new H()];
const gs: G[] = hs;
gs.push(new G());
let seen = "";
for (const h of hs) seen += h.name + h.ids.length + ("more" in h ? "+" : "-") + " ";
for (const g of gs) seen += g.name + g.ids.length + " ";
console.log(seen);
// stored through a function type
class Slot {
  value: number[] = [0];
  label: string = "s";
}
class Wide {
  label: string = "w";
  value: number[] = [1, 2];
  size: number = 2;
}
const fill: (w: Wide, v: number[]) => void = (s: Slot, v: number[]): void => {
  s.value = v;
};
const wide = new Wide();
fill(wide, [7, 8, 9]);
console.log(wide.value.length, wide.label, wide.size, new Slot().value.length);
// a plain copy behind the class's type: `Object.assign({}, x)` is its target, which is no instance
class Point {
  n: number = 5;
  items: number[] = [1, 2];
  label: string = "p";
}
function readPoint(x: Point): string {
  return x.items.length + ":" + x.label + ":" + x.n;
}
const point = new Point();
const plainCopy: Point = Object.assign({}, point);
const inferred = Object.assign({}, point);
const grown = Object.assign(new Point(), { label: "q" });
console.log(readPoint(point), readPoint(plainCopy), readPoint(inferred), readPoint(grown), plainCopy.items.length, plainCopy instanceof Point, grown instanceof Point);
