// An element read may be `undefined` (past the end, a hole): the value stays boxed where a use would
// tell `undefined` from NaN. An equality against a value that is a number for certain does not: both
// are unequal to it. Against another such read, or `undefined` itself, it does.
function typedArrays(): void {
  const a = new Float64Array(4); a[1] = 3;
  const b: number[] = [1, 2];
  const k = a[1]!, m = a[9]!, n = b[5]!, z = b[1]!;
  let q = 2;
  console.log(k === 3, m === 3, n === 2, z === q, m !== q, n != q, n == q, k !== 3);
  console.log(m === m, n === n, n === m, String(n), typeof m);
  const nan = 0 / 0;
  console.log(m === nan, n !== nan, k == nan, nan === m);
  let u: number | undefined;
  console.log(n === u, m == (u as any), n === undefined, m !== undefined);
}

// the open-addressing table the comparison is for
class Table {
  keys = new Float64Array(8);
  results = new Uint8Array(8);
  get(key: number): number {
    const keys = this.keys;
    const mask = keys.length - 1;
    for (let i = (key | 0) & mask; ; i = (i + 1) & mask) {
      const k = keys[i]!;
      if (k === key) return this.results[i]!;
      if (k === 0) return 0;
    }
  }
  set(key: number, result: number): void {
    const keys = this.keys;
    const mask = keys.length - 1;
    for (let i = (key | 0) & mask; ; i = (i + 1) & mask) {
      const k = keys[i]!;
      if (k === key || k === 0) { keys[i] = key; this.results[i] = result; return; }
    }
  }
}
function table(): void {
  const t = new Table();
  t.set(5, 2); t.set(13, 3); t.set(1.5, 7);
  console.log(t.get(5), t.get(13), t.get(1.5), t.get(6), t.get(21));
}

// a read past the end compared in a loop's exit, and one that is observed after the comparison
function scans(xs: number[], limit: number): number {
  let i = 0;
  while (xs[i]! !== limit && i < 10) i++;
  return i;
}
function observed(xs: number[]): string {
  const v = xs[3]!;
  const same = v === 4;
  return same + ":" + v;
}

typedArrays();
table();
console.log(scans([1, 2, 3], 3), scans([1, 2, 3], 9), observed([1, 2, 3]), observed([1, 2, 3, 4]));
