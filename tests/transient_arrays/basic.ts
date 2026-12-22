// arrays that die in their function, and the ways one of them can outlive it
type Node1 = { list: number[] | undefined; next: Node1 | undefined };
let out: number[][] = [];
let G: number[] | undefined;
class Box { items: number[] = []; put(x: number[]) { this.items = x; } }
const box = new Box();

function sum(a: number[]): number { let s = 0; for (const x of a) s += x; return s; }
function pair(a: number, b: number): number[] { return [a, b]; }
function same(a: number[]): number[] { return a; }
function store(a: number[]): void { G = a; }
function storeLater(a: number[], when: boolean): number { if (when) { out.push(a); return 1; } return a.length; }

function dies(i: number): number {
  const t = [i, i + 1, i + 2];
  return sum(t);
}
function viaPair(i: number): number {
  const p = pair(i, i * 2);
  const q = same(p);
  return q[0]! + q[1]!;
}
function escapesByGlobal(i: number): number { const t = [i]; store(t); return t[0]!; }
function escapesSometimes(i: number): number { const t = [i, i]; return storeLater(t, i % 3 === 0); }
function escapesByField(i: number): number { const t = [i, 7]; box.put(t); return t.length; }
function escapesByClosure(i: number): () => number { const t = [i, 8]; return () => t[0]! + t[1]!; }
function escapesByElement(i: number): number[][] { const t = [i]; const u = [t, [i + 1]]; return u; }
function pushes(n: number): number { const t: number[] = []; for (let i = 0; i < n; i++) t.push(i); return sum(t); }
function returnsOne(i: number): number[] { const a = [i, 1]; const b = [i, 2]; return i % 2 ? a : b; }
function loop(n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) { const t = [i, i + 1]; s += t[0]! * t[1]!; const u = returnsOne(i); s += u[1]!; }
  return s;
}
function main() {
  let s = 0;
  const kept: (() => number)[] = [];
  const nested: number[][][] = [];
  for (let i = 0; i < 2000; i++) {
    s += dies(i) + viaPair(i) + escapesByGlobal(i) + escapesSometimes(i) + escapesByField(i) + pushes(i % 40) + loop(3);
    if (i % 50 === 0) { kept.push(escapesByClosure(i)); nested.push(escapesByElement(i)); }
    if (G![0] !== i) throw new Error("G");
    if (box.items[0] !== i || box.items[1] !== 7) throw new Error("box");
  }
  let o = 0;
  for (const a of out) o += a.length + a[0]!;
  let k = 0;
  for (const f of kept) k += f();
  let n = 0;
  for (const u of nested) n += u[0]![0]! + u[1]![0]!;
  console.log(s, o, out.length, k, n);
}
main();
