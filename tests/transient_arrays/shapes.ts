// The arrays themselves: every size and shape a dead array may have when it is given back, and long loops, recursion
// and frames that die by an exception.
let sink = 0;
const kept: unknown[] = [];
function fill(n: number, v: number): number[] { const a: number[] = []; for (let i = 0; i < n; i++) a.push(v + i); return a; }
function total(a: number[]): number { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]!; return s; }

// sizes: in the cell, one external buffer, several, a large block
function sizes(): void {
  for (const n of [0, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 32, 33, 63, 64, 65, 100, 127, 128, 129, 500, 1000, 5000, 9000, 70000]) {
    for (let round = 0; round < 3; round++) {
      const a = fill(n, round);
      const b = a.slice();
      b.push(round);
      const c = a.concat(b);
      const d = c.filter(x => (x & 1) === 0);
      const e = d.map(x => x * 2);
      sink += total(e) + c.length + b.length;
    }
  }
}
// sparse, holes, a named property, deleted elements, a length written, frozen, sealed
function strange(i: number): number {
  const a: number[] = []; a[i % 50] = 1; sink += a.length;
  const b = [1, 2, 3]; delete b[1]; sink += b.length + (b[1] === undefined ? 1 : 0);
  const c: any = [4, 5]; c.name = "c" + i; sink += c.name.length;
  const d = [6, 7, 8]; d.length = 1; sink += d.length;
  const e = Object.freeze([9, 10]); sink += e[0]!;
  const f = [11, 12, 13]; f.length = 0; f.push(14); sink += f[0]!;
  const g: number[] = []; g[1_000_000 + i] = 1; sink += g.length;
  const h = new Array<number>(i % 9); sink += h.length; h.push(1); sink += h.length;
  const k = [, 1, , 2] as (number | undefined)[]; sink += k.length;
  const l = Object.seal([15]); sink += l.length;
  return a.length + b.length;
}
// a frame that logs more arrays than the log holds, a loop that makes them for long
function longLoop(n: number): number { let s = 0; for (let i = 0; i < n; i++) { const t = [i, i + 1]; const u = fill(3, i); s += t[1]! - t[0]! + u[2]!; if (i % 1000 === 0) kept.push(t); } return s; }
// recursion: every frame has arrays of its own, some returned, some kept
function tree(d: number): number[] {
  if (d === 0) return [1];
  const l = tree(d - 1); const r = tree(d - 1);
  const m = l.concat(r);
  if (d === 5) kept.push(l);
  return m;
}
function sortNum(a: number[]): number[] {
  if (a.length < 2) return a;
  const mid = a.length >> 1;
  const l = sortNum(a.slice(0, mid)); const r = sortNum(a.slice(mid));
  const out: number[] = [];
  let i = 0; let j = 0;
  while (i < l.length && j < r.length) out.push(l[i]! <= r[j]! ? l[i++]! : r[j++]!);
  while (i < l.length) out.push(l[i++]!);
  while (j < r.length) out.push(r[j++]!);
  return out;
}
// frames that end by an exception: their arrays are the catcher's to give back
function throwsDeep(d: number): number[] { const a = fill(d, d); if (d === 0) throw new Error("deep"); const r = throwsDeep(d - 1); return r.concat(a); }
function catchesDeep(i: number): number { const mine = [i, i + 1]; try { return throwsDeep(20).length; } catch (e) { return mine[0]! + mine[1]! + (e as Error).message.length; } }
// words, and a string's pieces
function words(s: string): number { const w = s.split(" "); let n = 0; for (const x of w) n += x.length; const u = w.map(x => x.toUpperCase()); return n + u.join("").length; }
// early returns before and after the arrays are made
function early(i: number): number {
  if (i % 4 === 0) return i;
  const a = [i, i];
  if (i % 4 === 1) return a.length;
  const b = [a.length, i, i];
  for (const x of b) { if (x === i) { const c = [x]; if (i % 4 === 2) return c[0]!; } }
  switch (i % 8) { case 3: { const d = [1, 2, 3, 4]; return d.length; } case 7: return b.length; default: return 0; }
}
// two names of one array, and an array through a loop's variable
function merged(n: number): number[] { let cur = [0]; for (let i = 1; i < n; i++) { const next = cur.concat([i]); if (i % 7 === 3) kept.push(cur); cur = next; } return cur; }
function swap(n: number): number { let a = [1]; let b = [2, 3]; for (let i = 0; i < n; i++) { const t = a; a = b; b = t; a.push(i); } kept.push(a); return b.length; }
function either(c: boolean): number[] { const x = [1, 2]; const y = [3, 4, 5]; const r = c ? x : y; return r; }
function outOfSwitch(i: number): number[] { let r: number[]; switch (i % 3) { case 0: r = [i]; break; case 1: r = [i, i]; break; default: r = fill(5, i); } return r; }

sizes();
for (let i = 0; i < 300; i++) sink += strange(i);
sink += longLoop(200_000);
for (let i = 0; i < 20; i++) sink += tree(8).length;
let seed = 7; const rnd: number[] = []; for (let i = 0; i < 3000; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; rnd.push(seed); }
const sorted = sortNum(rnd); for (let i = 1; i < sorted.length; i++) if (sorted[i - 1]! > sorted[i]!) throw new Error("order");
for (let i = 0; i < 100; i++) sink += catchesDeep(i);
for (let i = 0; i < 1000; i++) sink += words("the quick brown fox " + i) + early(i) + either(i % 2 === 0).length + outOfSwitch(i).length;
sink += merged(60).length + swap(50);
console.log(sink, kept.length);
console.log(JSON.stringify(kept.slice(-20)));
let h = 0; for (const k of kept) for (const x of k as number[]) h = (h * 31 + x) | 0;
console.log(h);
