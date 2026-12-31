// A number that was asked whether it is there is one; what is written again after the question, or was never asked, is not.
const m = new Map<string, number>([["a", 1], ["z", 0]]);
const show = (n: number): string => `${n} ${typeof n}`;
function direct(n: number): string { return String([n, 1][0]) + typeof n; }
class Box {
  n: number;
  constructor(n: number) { this.n = n; }
}
function asked(k: string): string {
  const hit = m.get(k);
  if (hit !== undefined) return direct(hit) + " " + new Box(hit).n + " " + (hit + 1);
  return "none " + hit;
}
console.log(1, asked("a"), asked("b"), asked("z"));
function again(k: string): string {
  let hit = m.get(k);
  if (hit === undefined) return "none";
  hit = m.get("none")!;
  return direct(hit);
}
console.log(2, again("a"), again("b"));
function inner(k: string): string {
  let hit = m.get(k);
  const drop = (): void => { hit = m.get("none"); };
  if (hit === undefined) return "none";
  drop();
  return direct(hit);
}
console.log(3, inner("a"));
function defaulted(n: number = 7, k = 2): string { return direct(n) + direct(k) + new Box(n).n; }
console.log(4, defaulted(), defaulted(m.get("b")), defaulted(m.get("b")!, 1), defaulted(3));
function kept(k: string): string {
  const a = m.get(k) ?? 5, b = m.get(k) || 6, c = m.get(k) && 7;
  return `${direct(a)} ${direct(b)} ${String(c)} ${new Box(m.get(k) ?? -1).n}`;
}
console.log(5, kept("a"), "|", kept("b"), "|", kept("z"));
const absent: Record<string, number> = { a: 1 };
console.log(6, absent.b ?? 5, direct(absent.b ?? 5), absent.b || 6, absent.a ?? 5, direct(absent.b), show(absent.b ?? m.get("none")!));
function either(v: string | number | undefined): string {
  if (typeof v === "number") return direct(v) + new Box(v).n;
  return typeof v;
}
console.log(7, either(1.5), either("s"), either(undefined));
function unknown(v: unknown): string {
  return typeof v === "number" ? direct(v) + (v - 1) : String(v);
}
console.log(8, unknown(1.5), unknown("s"), unknown(NaN), unknown(-0));
// equal to a number that is not there is not there
function equal(k: string): string {
  const v = m.get(k);
  if (v === absent.none) return `${v} ${typeof v}`;
  return "other";
}
console.log(9, equal("b"), equal("a"));
function destructured({ x = 3, y }: { x?: number; y?: number }): string {
  if (y === undefined) return direct(x) + " no y";
  return direct(x) + direct(y);
}
console.log(10, destructured({}), destructured({ x: m.get("b"), y: 2 }), destructured({ x: 1, y: m.get("b") }));
for (const [k, v] of [["a", m.get("a")], ["b", m.get("b")]] as [string, number | undefined][]) {
  if (v) console.log(11, k, direct(v));
  else console.log(12, k, v);
}
const first = m.get("a"), none = m.get("b");
const read = (): string => (first !== undefined ? direct(first) : "none") + (none !== undefined ? direct(none) : "none");
console.log(13, read());
// (a default that is not there itself)
function lying(n: number = absent.none, k: number = first! + 1): string { return direct(n) + direct(k); }
console.log(14, lying(), lying(2, m.get("none")));
