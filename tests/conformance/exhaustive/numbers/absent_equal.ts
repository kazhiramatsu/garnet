// Two numbers that are read from fields and only compared: undefined is equal to undefined, NaN to nothing.
const m = new Map<string, number>([["one", 1], ["uno", 1], ["nan", NaN], ["zero", 0], ["minus", -0], ["big", 2 ** 53]]);
class Point {
  x: number;
  y: number;
  constructor(x: number, y: number) { this.x = x; this.y = y; }
}
const same = (a: Point, b: Point): boolean => a.x === b.x;
const other = (a: Point, b: Point): boolean => a.x !== b.x;
function alike(a: Point, b: Point): boolean {
  const p = a.x, q = b.x;
  if (p !== q && (p === p || q === q)) return false;   // (NaN is like NaN here)
  return true;
}
function crossed(a: Point, b: Point): string { return `${a.x === b.y} ${a.y === b.x} ${a.y === a.y}`; }
const keys = ["one", "uno", "nan", "zero", "minus", "big", "none", "nothing"];
const points = keys.map((k) => new Point(m.get(k)!, m.get("one")!));
for (const [i, a] of points.entries()) {
  console.log(keys[i], points.map((b) => +same(a, b)).join(""), points.map((b) => +other(a, b)).join(""), points.map((b) => +alike(a, b)).join(""), crossed(a, points[0]));
}
// what was computed from a number that is not there is NaN, not undefined
for (const a of points) a.x = a.x + 1;
console.log(points.map((a) => +same(a, points[6])).join(""), points.map((a) => +same(a, a)).join(""), points[6].x);
for (const a of points) a.y = a.x * m.get("none")!;
console.log(points.map((a) => crossed(a, a)).join("|"));
// a variable that is one of the two or what was counted
function either(a: Point, b: Point, pick: boolean): boolean {
  let n = a.x;
  if (pick) n = a.x - b.x;
  return n === b.x;
}
const gone = new Point(m.get("none")!, m.get("none")!);
console.log(either(gone, gone, false), either(gone, gone, true), either(points[0], points[1], false), either(gone, points[0], false));
// arithmetic, a test and a constant beside the comparison
function mixed(a: Point, b: Point): string {
  const p = a.x, q = b.x;
  const eq = p === q;
  return `${eq} ${p + q} ${p > 1} ${p === 1} ${p ? 1 : 2}`;
}
console.log(mixed(gone, gone), mixed(points[1], points[0]), mixed(gone, points[0]));
// one that is looked at elsewhere too
function looked(a: Point, b: Point): string {
  const p = a.x, q = b.x;
  return `${p === q} ${p}`;
}
console.log(looked(gone, gone), looked(points[2], points[2]), looked(points[0], points[0]));
// objects of other shapes behind the type
class Spot {
  x: number;
  y: number;
  constructor(x: number, y: number) { this.x = x; this.y = y; }
}
const level = (a: Spot, b: Spot): string => `${a.x === b.x} ${a.x !== b.x} ${a.x === b.y}`;
const loose: Spot[] = [{ x: m.get("none")!, y: 1 }, { x: NaN, y: 1 }, { x: 2, y: 1 }, new Spot(2, 1)];
console.log(loose.map((a) => loose.map((b) => +(a.x === b.x)).join("")).join(" "), loose.map((a) => +(a.x === gone.x)).join(""));
const nothing: Spot = JSON.parse("{}");
console.log(level(nothing, nothing), level(nothing, new Spot(1, m.get("none")!)));
