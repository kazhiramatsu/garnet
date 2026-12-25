// @oracle esnext
// T6: narrowing puts a plain object behind a class type without a cast and without a flow into the class:
// (a) `"items" in x` narrows A | Plain to A, and a Plain value may have an `items` of its own;
// (b) the false branch of a type guard `x is Plain` narrows A | Plain to A, whatever the guard answered.
class A {
  items: number[] = [1, 2];
  count(): number { return this.items.length; }
}
interface Plain { other: number; }
const sneaky = { other: 1, items: "a string of more than a few units" };
const pl: Plain = sneaky;
function byIn(x: A | Plain): number {
  let n = -1;
  for (let i = 0; i < 1; i++) { if ("items" in x) n = x.items.length; }
  return n;
}
function isPlain(x: A | Plain): x is Plain { return "other" in x && (x as Plain).other > 5; }
function byGuard(x: A | Plain): number {
  let n = -1;
  for (let i = 0; i < 1; i++) { if (!isPlain(x)) n = x.items.length; }
  return n;
}
function attempt(f: () => number): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
console.log(new A().count(), attempt(() => byIn(pl)), attempt(() => byGuard(pl)));
