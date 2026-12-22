// A view's element stored from a value that may be a number or undefined (`to[i] = from[j]!` past the end of
// `from`), and from any value at all: the number goes to the slot in line, anything else is converted as the
// element's kind says; an index past the end stores nothing, and the value is converted all the same.
function copyUnits(to: Uint16Array, from: Uint16Array, start: number, end: number): number {
  let at = 0;
  for (let i = start; i < end; i++) {
    to[at] = from[i]!;
    at++;
  }
  return at;
}
function widen(to: Float64Array, from: Int32Array, end: number): void {
  for (let i = 0; i <= end; i++) to[i] = from[i]!;
}
function storeAny(to: Uint8Array | Int32Array | Uint8ClampedArray, xs: any[]): void {
  for (let i = 0; i < xs.length; i++) to[i] = xs[i];
}
function storeAnyAt(to: Float32Array, i: any, x: any): void {
  to[i] = x;
}
function main(): void {
  const from = new Uint16Array(40);
  const to = new Uint16Array(64).fill(7);
  for (let i = 0; i < from.length; i++) from[i] = i * 1000;
  console.log(copyUnits(to, from, 3, 45), to.join(","));   // two elements past the end: 0, not 7
  console.log(copyUnits(new Uint16Array(4), from, 0, 40));   // a destination that ends first

  const f = new Float64Array(6);
  widen(f, new Int32Array([1, -2, 3]), 4);
  console.log(f.join(","));   // undefined is NaN in a view of doubles

  let calls = 0;
  const counted = { valueOf: () => { calls++; return 300; } };
  const values: any[] = [1.9, "7", null, undefined, true, counted, -1, "x", NaN, -0.5, 1e10, 255.5, counted];
  const u = new Uint8Array(values.length), s = new Int32Array(values.length), c = new Uint8ClampedArray(values.length);
  storeAny(u, values);
  storeAny(s, values);
  storeAny(c, values);
  console.log(u.join(","));
  console.log(s.join(","));
  console.log(c.join(","));
  storeAny(new Uint8Array(3), values);   // past the end: converted, stored nowhere
  console.log(calls);

  const g = new Float32Array(3);
  storeAnyAt(g, 0, 1.5);
  storeAnyAt(g, "1", "2.25");
  storeAnyAt(g, 2.5, 9);
  storeAnyAt(g, -1, 9);
  storeAnyAt(g, "name", 9);
  console.log(g.join(","), Object.keys(g).join(","), (g as any).name);
  for (const bad of [Symbol("s"), 1n]) {
    try {
      storeAnyAt(g, 0, bad);
      console.log("stored");
    } catch (e) {
      console.log((e as Error).constructor.name, g[0]);
    }
  }
}
main();
