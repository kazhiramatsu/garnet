// T4: a class value typed with a construct signature of another class (no cast): the structural flows follow
// call signatures, not construct signatures. `new K()` is typed A and makes a B, a class of another hierarchy.
class A {
  items: number[] = [1, 2];
  constructor() {}
  count(): number { return this.items.length; }
}
class B {
  pad: string = "a string of more than a few units";
  items: number[] = [7];
  constructor() {}
  count(): number { return 100 + this.items.length; }
}
const K: new () => A = B;
function size(a: A): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += a.items.length;
  return n;
}
function run(): string {
  const x = new K();
  try { return String(size(x)) + " " + String(x.items.length); } catch (e) { return (e as Error).constructor.name; }
}
console.log(new A().count(), run());
