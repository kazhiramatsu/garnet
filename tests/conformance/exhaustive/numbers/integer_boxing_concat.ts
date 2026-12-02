// Both operand orders take the integer fast path. Coercing the other operand
// must still run valueOf, and mixing a BigInt with a Number must throw.
function addBoth(other: any, seed: number) {
  const i = seed | 0;
  console.log(other + i, i + other);
}
function main() {
  addBoth("row:", -17);
  addBoth("長い文字列", 2147483647);
  addBoth({ valueOf() { console.log("valueOf"); return 10; } }, 2);
  try { addBoth(1n, 2); } catch (e) { console.log(e instanceof TypeError); }
  const large = [2 ** 53, 2 ** 53 + 1, 2 ** 53 + 2, -9007199254740993, -(2 ** 63)];
  for (const n of large) console.log("" + n, n + "");
  let text = "桁:";
  for (let i = -8; i < 12; i++) text += i;
  console.log(text);
  for (const n of new Float64Array([-0, NaN, Infinity, -Infinity])) {
    console.log(Object.is(n, -0), Number.isNaN(n), 1 / n, "" + n);
  }
}
main();
