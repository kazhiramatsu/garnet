// T22: `const K: new () => A = B` (B assignable to A, no cast): which class does `new K()` make?
class A {
  items: number[] = [1, 2];
  tag(): string { return "A" + this.items.length; }
}
class B {
  items: number[] = [7, 8, 9];
  tag(): string { return "B" + this.items.length; }
}
const K: new () => A = B;
const x = new K();
console.log(x.tag(), x.items.length, x instanceof B);
