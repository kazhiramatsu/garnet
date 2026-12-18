// A typed-array loop whose index local is read before the body assigns it (`s += a[t]; t = i + 1; s += b[t];`):
// the first read is of the value the previous iteration left. The versioned prefix loop took every access by
// a local of the form `i + off` for `[i + off]`, that one included (it read a[i + 1], with no clamp on a).
function f(a: Uint8Array, b: Uint8Array, n: number): number {
  let s = 0;
  let t = 0;
  for (let i = 0; i < n; i++) {
    s += a[t];
    t = i + 1;
    s += b[t];
  }
  return s;
}
function g(a: Uint8Array, b: Uint8Array, n: number): number {
  let s = 0;
  let t = 0;
  for (let i = 0; i < n; i++) {
    const x = a[t];
    t = i + 2;
    const y = b[t];
    s = s + x * 3 + y;
  }
  return s;
}
const a = new Uint8Array(40);
const b = new Uint8Array(64);
for (let i = 0; i < 40; i++) a[i] = i + 1;
for (let i = 0; i < 64; i++) b[i] = 100;
console.log(f(a, b, 16));
console.log(g(a, b, 16));
