// A remainder by a constant whose left side has a known largest value: one subtraction below twice the divisor, nothing
// below it, a division of 32 bits above; on both sides of each limit.
function sumMod(n: number, m: number): number { let s = 0; for (let i = 0; i < n; i++) { s = (s + (i % 100) * (i % 7)) % 1000007; } return s + m; }
function tight(n: number): number { let s = 0; for (let i = 0; i < n; i++) { s = (s + i % 10) % 10; } return s; }
function over(n: number): number { let s = 0; for (let i = 0; i < n; i++) { s = (s + i % 12) % 10; } return s; }
function same(n: number): number { let s = 0; for (let i = 0; i < n; i++) { const r = i % 7; s = s + r % 7 + r % 8 + r % 6; } return s; }
function two(n: number): number { let a = 1, b = 1; for (let i = 0; i < n; i++) { const t = (a + b) % 1009; a = b; b = t; } return a * 10000 + b; }
function late(n: number): number { let s = 5000; for (let i = 0; i < n; i++) { s = s % 1000 + i % 3; } return s; }
function start(s: number, n: number): number { for (let i = 0; i < n; i++) { s = (s + i % 5) % 10; } return s; }
function lens(xs: number[], w: string): number { let s = 0; for (let i = 0; i < xs.length; i++) { s = (s + (xs.length - i) % 9 + w.length % 5) % 13; } return s; }
function neg(n: number): string { let s = 0, o = ""; for (let i = 0; i < n; i++) { s = (s - i % 4) % 5; o += (Object.is(s, -0) ? "-0" : s) + " "; } return o; }
function big(n: number): number { let s = 1; for (let i = 0; i < n; i++) { s = (s * 31 + i % 17) % 4294967296; } return s; }
function huge(n: number): number { let s = 1; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) % 2147483648; } return s; }
console.log(sumMod(100000, 1), tight(99), tight(1000), over(99), over(100), over(12), same(50), two(500), late(1), late(20));
console.log(start(3, 4), start(1234, 3), start(1234, 0), start(0.5, 3), start(-7, 2), lens(new Array(50).fill(0), "abcdefg"), neg(9), big(50), huge(40));
function lcg(n: number): number { let s = 1; for (let i = 0; i < n; i++) { s = (s * 31 + 17) % 1000007; } return s; }
function step(n: number): number { let s = 1; for (let i = 0; i < n; i++) { s = (s + 5 * (s & 7)) % 1000; } return s; }
console.log(lcg(2000), step(2000));
// the limits themselves: 2 * 9 is below 2 * 10, 2 * 10 is not; a bound of 2^32 - 1 and one above it
function edge(k: number, n: number): string { let o = ""; for (let i = 0; i < n; i++) { const a = i % 10, b = i % 11, c = i % 65536, d = i % 65537;
  o += ((a + a) % 10) + "," + ((b + b) % 10) + "," + ((b + b) % 20) + "," + ((b + b) % 21) + "," + ((c * 65537) % 7) + "," + ((c * 65538) % 7) + "," + ((d * 65536) % 7) + "," + ((c * 65537 + k) % 7) + ";"; } return o; }
function top(xs: number[]): string { let o = ""; for (const x of xs) { const i = x >>> 0; const c = i % 65536; o += ((c * 65537) % 1000) + "," + ((c * 65538) % 1000) + "," + ((c * 65537 + (i % 2)) % 1000) + ";"; } return o; }
console.log(edge(5, 23)); console.log(top([65535, 131071, 4294967295, 0, 1, 65534]));
