// The remainder of two numbers of which nothing is known: integers take a division, all else what the specification says.
const values: number[] = [0, -0, 1, -1, 2, -2, 3, 5, -5, 7, 0.5, -0.5, 1.5, -2.75, 1e-300, 5e-324, 255, 65536, 2147483647, 2147483648, -2147483648,
  4294967295, 4294967296, 4294967297, -4294967297, 9007199254740991, 9007199254740992, 9007199254740994, -9007199254740992, 1e20, -1e20, 1e300, 1.7976931348623157e308, Infinity, -Infinity, NaN];
function rem(x: number, y: number): number { return x % y; }
function show(v: number): string { return Object.is(v, -0) ? "-0" : String(v); }
for (const x of values) console.log(show(x), values.map((y) => show(rem(x, y))).join(" "));
function gcd(a: number, b: number): number { while (b !== 0) { const t = a % b; a = b; b = t; } return a; }
function countPrimes(from: number, to: number): number {
  let count = 0;
  for (let n = Math.max(from, 2); n < to; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) count++;
  }
  return count;
}
const [a, b] = ["1071", "462"].map(Number);
console.log(gcd(a, b), gcd(-a, b), gcd(a, 0.5), gcd(2 ** 53, 6), gcd(1e21, 3e5), countPrimes(a, a * 9), countPrimes(-3.5, 40));
let w = 1.25; w %= 0.5; const u: any = "17"; console.log(w, u % 5, (u as any) % "4", -7 % a, a % -7);
