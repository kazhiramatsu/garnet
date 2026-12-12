// `arr.length = n` is stored in line where it only drops elements of a dense array nothing protects
// (ts_array_set_length_try), and a copy of 4 to 64 elements (slice, concat, spread) has its elements in its
// cell (array_copy_ranges). Every other receiver and value of the length store, and the copies' sizes
// around the two layouts' limits, growing after the copy, holes kept.
function show(xs: any[]): string {
  const parts: string[] = [];
  for (let i = 0; i < xs.length; i++) parts.push(i in xs ? String(xs[i]) : "_");
  return xs.length + "[" + parts.join(",") + "]";
}
function attempt(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    return (e as Error).constructor.name;
  }
}
// dropping elements, keeping, growing
const a = [1, 2, 3, 4, 5];
a.length = 3;
console.log(show(a));
a.length = 3;
console.log(show(a));
a.length = 0;
console.log(show(a), a[0], a[2]);
a.push(7);
console.log(show(a));
a.length = 4;
console.log(show(a), 1 in a);
a[3] = 9;
a.length = 1;
a.length = 3;
console.log(show(a));
// a list emptied for its next use, as a parser's scratch lists are
const scratch: number[] = [];
let total = 0;
for (let round = 0; round < 50; round++) {
  for (let i = 0; i <= round % 7; i++) scratch.push(round * 10 + i);
  const kept = scratch.slice();
  scratch.length = 0;
  total += kept.length * 1000 + (kept[kept.length - 1] ?? -1) + scratch.length;
}
console.log(total);
// values that are no such integer
for (const v of [1.5, -1, NaN, Infinity, 4294967296, "2", "x", null, undefined, true, { valueOf: () => 1 }] as any[]) {
  const b = [1, 2, 3];
  console.log(attempt(() => ((b.length = v), show(b))));
}
// arrays that something protects
const frozen = Object.freeze([1, 2, 3]) as number[];
console.log(attempt(() => ((frozen.length = 1), "set")), show(frozen));
console.log(attempt(() => ((frozen.length = 3), "set")), show(frozen));
const sealed = Object.seal([1, 2, 3]);
console.log(attempt(() => ((sealed.length = 1), "set")), show(sealed));
const fixed = [1, 2, 3];
Object.defineProperty(fixed, "length", { writable: false });
console.log(attempt(() => ((fixed.length = 1), "set")), show(fixed));
const accessor = [1, 2, 3];
Object.defineProperty(accessor, 1, { get: () => 20, configurable: true });
accessor.length = 1;
console.log(show(accessor));
const pinned = [1, 2, 3];
Object.defineProperty(pinned, 1, { value: 2, configurable: false });
console.log(attempt(() => ((pinned.length = 0), "set")), show(pinned));
const sparse: number[] = [];
sparse[500000] = 1;
sparse[3] = 2;
sparse.length = 10;
console.log(sparse.length, sparse[3], sparse[500000]);
const holey = [1, , 3, , 5];
holey.length = 4;
console.log(show(holey));
// receivers that are no arrays
const plain: any = { length: 5, 0: "a" };
plain.length = 2;
console.log(plain.length, Object.keys(plain).join("|"));
console.log(attempt(() => (((new Uint8Array(3) as any).length = 1), "set")));
console.log(attempt(() => ((("abc" as any).length = 1), "set")));
const fn: any = function (x: number, y: number) {};
console.log(attempt(() => ((fn.length = 9), fn.length)));
const viaProxy = new Proxy([1, 2, 3], {
  set(t, k, v) {
    console.log("set", String(k), v);
    return Reflect.set(t, k, v);
  },
});
viaProxy.length = 1;
console.log(show(viaProxy));
class List extends Array<number> {}
const sub = new List();
sub.push(1, 2, 3);
sub.length = 1;
console.log(show(sub), sub instanceof List);
// copies around the layouts' limits (3 elements in the base cell, up to 64 in a cell of their own)
for (const n of [0, 1, 3, 4, 5, 63, 64, 65, 200]) {
  const src: number[] = [];
  for (let i = 0; i < n; i++) src.push(i);
  const c = src.slice();
  c.push(-1);
  c[0] = 100;
  const d = src.concat(src);
  const e = [...src];
  e.length = n >> 1;
  const f = src.slice(1, -1);
  f.unshift(-2);
  console.log(n, c.length, c[c.length - 1], src[0], d.length, d[d.length - 1], e.length, f.length, f[0], f[f.length - 1]);
}
const withHoles = [1, , , 4, , 6, 7];
const copied = withHoles.slice();
console.log(show(copied), show(withHoles.slice(1, 5)), show(withHoles.concat([, 9])));
const frozenCopy = frozen.slice();
frozenCopy.push(4);
console.log(show(frozenCopy), Object.isFrozen(frozenCopy));
