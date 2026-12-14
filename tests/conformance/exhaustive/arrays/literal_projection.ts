// Direct projections can use the literal's initialized slots. Unselected
// paths, missing entries and calls that keep or change the array need care.
function first(xs: string[]): string { return xs[0]; }
function second(xs: number[]): number | undefined { return xs[1]; }
function size(xs: number[]): number { return xs.length; }
function guarded(xs: number[]): number {
  if (xs.length === 1) return xs[0];
  return 99;
}
let effects = 0;
function change(xs: number[]): number {
  if (xs.length === 1) { effects++; xs[0] = 321; }
  return xs[0];
}
let held: number[] = [];
function keep(xs: number[]): number { held = xs; return xs[0]; }
function readOne(x: string): string { return first([x]); }
function readTwo(x: number, y: number): number | undefined { return second([x, y]); }
function readLength(): number { return size([]); }
function readGuarded(x: number): number { return guarded([x]); }
console.log(readOne("yes"), readTwo(1, 2), readLength(), readGuarded(83));
console.log(guarded([3, 4]), second([5]), change([6]), effects, keep([7]), held[0]);
const aliased = [8];
console.log(first([""]), change(aliased), aliased[0], effects);
