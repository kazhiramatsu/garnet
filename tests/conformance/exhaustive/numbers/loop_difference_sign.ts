// `n - i` in a loop that runs while `i < n` is not negative, until the body moves one of the two: the remainder of a
// negative difference was the difference itself (`i = i + 50; (n - i) % 10` was -47).
function late(N: number): number {
  let i = 0, s = 0;
  while (i < N) { i = i + 50; s = s + (N - i) % 10; }
  return s;
}
function shrink(N: number, step: number): number {
  let i = 0, s = 0, m = N;
  while (i < m) { m = m - step; s = s + (m - i) % 10; i = i + 1; }
  return s;
}
function neg(N: number): string {
  let i = 0, out = "";
  while (i < N) { i = i + 7; const r = (N - i) % 7; out += (Object.is(r, -0) ? "-0" : String(r)) + ","; }
  return out;
}
function inner(N: number): number {
  let i = 0, s = 0;
  while (i < N) { for (let k = 0; k < 3; k++) { s = s + (N - i) % 5; i = i + 4; } }
  return s;
}
const ns: number[] = [3, 11, 60, 7, 14, 1000];
for (const n of ns) console.log(n, late(n), shrink(n, 40), neg(n).slice(0, 60), inner(n));
function lateLen(xs: number[]): number {
  const N = xs.length; let i = 0, s = 0;
  while (i < N) { i = i + 50; s = s + (N - i) % 10; }
  return s;
}
function negLen(xs: number[]): string {
  const N = xs.length; let i = 0, out = "";
  while (i < N) { i = i + 7; const r = (N - i) % 7; out += (Object.is(r, -0) ? "-0" : String(r)) + ","; }
  return out;
}
function innerLen(xs: number[]): number {
  const N = xs.length; let i = 0, s = 0;
  while (i < N) { for (let k = 0; k < 3; k++) { s = s + (N - i) % 5; i = i + 4; } }
  return s;
}
function bigLen(xs: number[]): number {
  const N = xs.length; let i = 0, last = 0;
  while (i < N) { i = i + 47; last = (N - i) % 10; }
  return last;
}
for (const n of [1, 3, 11, 60, 7, 14, 1000]) { const xs = new Array(n).fill(0); console.log(n, lateLen(xs), negLen(xs).slice(0, 60), innerLen(xs), bigLen(xs)); }
function either(xs: number[], more: number): number {
  const N = xs.length; let i = 0, s = 0;
  while (i < N || more > 0) { s = s + (N - i) % 10; i = i + 7; more = more - 1; }
  return s;
}
function branch(xs: number[]): number {
  const N = xs.length; let i = 0, s = 0;
  while (i < N) { if (i % 2 === 0) { i = i + 33; s = s + (N - i) % 10; } else { s = s + (N - i) % 10; i = i + 5; } s = s + (N - i) % 4; }
  return s;
}
function caught(xs: number[]): number {
  const N = xs.length; let i = 0, s = 0;
  while (i < N) { try { i = i + 31; if (i > 40) throw i; s = s + (N - i) % 10; } catch { s = s + (N - i) % 10; } }
  return s;
}
function lowered(xs: number[]): number {
  let n = xs.length, i = 0, s = 0;
  while (i < n) { s = s + (n - i) % 3; n = n - 9; s = s + (n - i) % 10; i = i + 1; }
  return s;
}
for (const n of [1, 3, 11, 60, 100]) { const xs = new Array(n).fill(0); console.log(either(xs, 3), branch(xs), caught(xs), lowered(xs)); }
