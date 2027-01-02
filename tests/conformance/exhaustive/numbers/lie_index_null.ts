// An index parameter typed number given null, boolean or string through `any` (direct and indirect calls, and checked mode).
const w: any = { z: null, b: true, s: "0", len: "length" };
function at(xs: number[], i: number): unknown { return xs[i]; }
function writeAt(xs: number[], i: number, v: number): string { xs[i] = v; return `${xs[0]},${xs.length},${Object.keys(xs).join()}`; }
const arr = [10, 20];
console.log(at(arr, w.z), at(arr, w.b), at(arr, w.s), at(arr, w.len), (at as any)(arr, null));
console.log(writeAt([1, 2], w.z, 9), writeAt([1, 2], w.s, 9));
export {};
