// A local the compiler knows for an array is read, stored and pushed without a test of its receiver
// (known_array_locals in emit_c.rs, docs/receiver_proofs_design.md "Arrays"): the array a typed `for..of`
// walks, which is an array whatever the receiver was, and the local of an array literal, used after its
// definition. Receivers that are no arrays behind an array type, arrays that change while they are walked,
// holes, a hole the prototype answers, accessor elements, frozen and dictionary arrays, and the locals that
// are not known: read before their definition, beside it, or in the handler of its `try`.
function sum(xs: number[]): number {
  let t = 0;
  for (const x of xs) t += x;
  return t;
}
function join(xs: readonly string[]): string {
  let s = "";
  for (const x of xs) s += "[" + x + "]";
  return s;
}
function grow(xs: number[]): string {
  const seen: number[] = [];
  for (const x of xs) {
    seen.push(x);
    if (x < 3) xs.push(x + 10);
  }
  return seen.join(",");
}
function shrink(xs: number[]): string {
  const seen: number[] = [];
  for (const x of xs) {
    seen.push(x);
    xs.pop();
  }
  return seen.join(",");
}
function cut(xs: number[]): string {
  const seen: number[] = [];
  for (const x of xs) {
    seen.push(x);
    if (x === 2) xs.length = 3;
  }
  return seen.join(",");
}
function nested(rows: number[][]): number {
  let t = 0;
  for (const row of rows) for (const x of row) t = t * 3 + x;
  return t;
}
function described(xs: (number | undefined)[]): string {
  const out: string[] = [];
  for (const x of xs) out.push(x === undefined ? "u" : String(x));
  return out.join(",");
}
console.log(sum([1, 2, 3]), sum([]), join(["a", "b"]), nested([[1, 2], [], [3]]));
// behind an array type, something else
console.log(sum(new Set([1, 2, 3]) as unknown as number[]));
function* gen(): Generator<number> {
  yield 4;
  yield 5;
}
console.log(sum(gen() as unknown as number[]));
console.log(sum(new Proxy([6, 7], {}) as number[]));
console.log(join("abc" as unknown as string[]));
console.log(sum(new Float64Array([1.5, 2.5]) as unknown as number[]));
console.log(sum(new Map([[1, 2]]).keys() as unknown as number[]));
for (const bad of [undefined, null, 5, {}] as any[]) {
  try {
    console.log(sum(bad));
  } catch (e) {
    console.log((e as Error).constructor.name);
  }
}
// the array changes while it is walked
console.log(grow([1, 2, 5]), shrink([1, 2, 3, 4, 5]), cut([1, 2, 3, 4, 5, 6]));
// holes; a hole the prototype answers; an accessor element; a far index
const holey: (number | undefined)[] = [1, , 3];
console.log(described(holey));
(Array.prototype as any)[1] = 99;
console.log(described(holey), described([7, , 8]));
delete (Array.prototype as any)[1];
console.log(described(holey));
const acc = [1, 2, 3];
let reads = 0;
Object.defineProperty(acc, 1, {
  get() {
    reads++;
    return 20;
  },
});
console.log(sum(acc), reads);
const far: number[] = [];
far[3] = 4;
console.log(described(far));

// the local of an array literal
function growth(n: number): number {
  const xs: number[] = [];
  for (let i = 0; i < n; i++) xs.push(i * 2);
  for (let i = 0; i < n; i++) xs[i] = xs[i]! + 1;
  let t = 0;
  for (let i = 0; i < xs.length; i++) t += xs[i]!;
  return t;
}
function copies(): string {
  const a = [1, 2, 3];
  const b = a;
  b.push(4);
  b[0] = 9;
  return a.length + ":" + a[0] + ":" + b[3] + ":" + a[7];
}
function frozenPush(): string {
  const xs: number[] = [1, 2];
  Object.freeze(xs);
  try {
    xs.push(3);
  } catch (e) {
    return (e as Error).constructor.name + xs.length;
  }
  return "pushed";
}
function frozenStore(): string {
  const xs: number[] = [1, 2];
  Object.freeze(xs);
  try {
    xs[0] = 9;
  } catch (e) {
    return (e as Error).constructor.name + xs[0];
  }
  return "stored";
}
function sealedStore(): string {
  const xs: number[] = [1, 2];
  Object.seal(xs);
  xs[1] = 7;
  try {
    xs[2] = 9;
  } catch (e) {
    return (e as Error).constructor.name + xs.join("|");
  }
  return "stored";
}
function dictionary(): string {
  const xs: number[] = [1, 2, 3];
  let calls = 0;
  Object.defineProperty(xs, 1, {
    get() {
      calls++;
      return 20;
    },
    set(_v: number) {
      calls += 100;
    },
    configurable: true,
  });
  xs[1] = 5;
  xs.push(4);
  let t = 0;
  for (let i = 0; i < xs.length; i++) t += xs[i]!;
  return t + ":" + calls + ":" + xs.length;
}
function readonlyLength(): string {
  const xs: number[] = [1];
  Object.defineProperty(xs, "length", { writable: false });
  try {
    xs.push(2);
  } catch (e) {
    return (e as Error).constructor.name + xs.length;
  }
  return "pushed";
}
function farIndex(): string {
  const xs: number[] = [];
  xs[5] = 1;
  xs[300000] = 2;
  xs.push(3);
  let seen = 0;
  for (let i = 0; i < xs.length; i++) if (xs[i] !== undefined) seen++;
  return xs.length + ":" + xs[5] + ":" + xs[300000] + ":" + xs[300001] + ":" + xs[7] + ":" + seen;
}
function keysThatAreNoIndex(): string {
  const xs: number[] = [1, 2];
  const i = -1;
  xs[i] = 7;
  return xs[i] + ":" + xs.length + ":" + Object.keys(xs).join("|");
}
function literalWalked(): string {
  const xs = [3, 1, 2];
  const out: string[] = [];
  for (const x of xs) {
    out.push(String(x));
    if (x === 3) xs.push(8);
  }
  return out.join(",");
}
console.log(growth(0), growth(1), growth(100), copies(), frozenPush(), frozenStore(), sealedStore());
console.log(dictionary(), readonlyLength(), farIndex(), keysThatAreNoIndex(), literalWalked());
// not known: read before the definition (the second round reads the first round's array, the first
// reads nothing), defined in a branch, defined in the `try` whose handler reads it
function early(n: number): string {
  let xs!: number[];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    try {
      out.push(xs.length + "/" + xs[0]);
      xs.push(i);
    } catch (e) {
      out.push((e as Error).constructor.name);
    }
    xs = [i, i + 1];
  }
  return out.join(",");
}
function beside(c: boolean): string {
  let xs!: number[];
  if (c) xs = [1, 2, 3];
  try {
    xs.push(4);
    return xs.length + "/" + xs[3];
  } catch (e) {
    return (e as Error).constructor.name;
  }
}
function handled(fail: boolean): string {
  let xs!: number[];
  try {
    if (fail) throw new Error("x");
    xs = [1];
    return "ok" + xs.length;
  } catch {
    try {
      return "len" + xs.length;
    } catch (e) {
      return (e as Error).constructor.name;
    }
  }
}
function copiedEarly(n: number): string {
  let a!: number[];
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const b = a;
    try {
      out.push(String(b.length));
    } catch (e) {
      out.push((e as Error).constructor.name);
    }
    a = [i];
  }
  return out.join(",");
}
console.log(early(3), beside(true), beside(false), handled(false), handled(true), copiedEarly(3));
