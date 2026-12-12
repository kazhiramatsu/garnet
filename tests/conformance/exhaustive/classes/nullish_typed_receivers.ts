// A class-typed value can be undefined or null whatever its type says: an element past an array's end, a
// hole, a `!`, a Map's missing value, a cast. A typed access of it read the class's layout out of nothing
// (a fault, Session 373): a method called on it, and a parameter typed with the class that receives it and
// is read, written or called on. V8 throws a TypeError a `try` catches, naming what was read.
class P {
  id: number = 1;
}
class A extends P {
  items: number[] = [1, 2];
  n: number = 5;
  name: string = "a";
  next: A | undefined = undefined;
  show(): number {
    return this.items.length;
  }
  label(): string {
    return this.name;
  }
  count(): number {
    return this.n;
  }
  ident(): number {
    return this.id;
  }
  get size(): number {
    return this.items.length;
  }
  set size(v: number) {
    this.items.length = v;
  }
  chain(other: A): number {
    return this.n + other.n;
  }
}
const xs: A[] = [new A()];
const sparse: A[] = [];
sparse[2] = new A();
let line = 0;
function attempt(f: () => unknown): void {
  line++;
  try {
    console.log(line, String(f()));
  } catch (e) {
    console.log(line, (e as Error).constructor.name + ": " + (e as Error).message);
  }
}
// a method, a getter and a setter of an element past the end, of a hole, of a missing value
attempt(() => xs[5].show());
attempt(() => xs[5].count());
attempt(() => xs[5].ident());
attempt(() => xs[5].label());
attempt(() => xs[5].size);
attempt(() => {
  xs[5].size = 0;
  return "set";
});
attempt(() => sparse[0].show());
attempt(() => {
  let t = 0;
  for (const a of sparse) t += a.show();
  return t;
});
const byName = new Map<string, A>();
attempt(() => byName.get("k")!.show());
attempt(() => xs[0].next!.label());
attempt(() => xs[0].next!.next!.items.length);
attempt(() => xs[0].chain(xs[5]));
attempt(() => xs[5].chain(xs[0]));
// a field of it (the read by a hint was right before; here for the record)
attempt(() => xs[5].items.length);
attempt(() => xs[5].n);
attempt(() => {
  xs[5].n = 3;
  return "stored";
});
// a parameter typed with the class
function arrayField(p: A): number {
  return p.items.length;
}
function numberField(p: A): number {
  return p.n;
}
function stringField(p: A): string {
  return p.name;
}
function rootField(p: A): number {
  return p.id;
}
function method(p: A): number {
  return p.show();
}
function getter(p: A): number {
  return p.size;
}
function store(p: A): string {
  p.n = 7;
  return "stored";
}
function storeArray(p: A): string {
  p.items = [];
  return "stored";
}
function element(p: A): number {
  return p.items[0];
}
function inLoop(p: A): number {
  let t = 0;
  for (let k = 0; k < 3; k++) t += p.items.length + p.n;
  return t;
}
function second(p: A, q: A): boolean {
  return p.n === q.n;
}
function unused(p: A, use: boolean): number {
  return use ? p.n : -1;
}
function passedOn(p: A): number {
  return numberField(p) + 1;
}
function nullable(p: A | undefined): number {
  return p!.items.length;
}
function afterTest(p: A): string {
  return p === undefined ? "none" : p.name;
}
for (const f of [arrayField, numberField, rootField, method, getter, element, inLoop, passedOn]) {
  attempt(() => f(xs[5]));
  attempt(() => f(xs[0]));
}
attempt(() => stringField(xs[5]));
attempt(() => store(xs[5]));
attempt(() => storeArray(xs[5]));
attempt(() => second(xs[0], xs[5]));
attempt(() => second(xs[5], xs[0]));
attempt(() => unused(xs[5], false));
attempt(() => unused(xs[5], true));
attempt(() => nullable(undefined));
attempt(() => afterTest(xs[5]));
attempt(() => afterTest(xs[0]));
attempt(() => arrayField(null as unknown as A));
attempt(() => method(null as unknown as A));
attempt(() => store(sparse[1]));
// the error is one a program handles and goes on
let handled = 0;
for (let i = 0; i < 4; i++) {
  try {
    handled += arrayField(xs[i]) + xs[i].show();
  } catch {
    handled += 100;
  }
}
console.log(handled, xs[0].show(), arrayField(xs[0]));
