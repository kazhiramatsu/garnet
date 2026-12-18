// Exercise the number path on both sides of the one-subtraction range.
function remainder(x: number): void {
  const r = x % 7;
  console.log(r, Object.is(r, -0), x % -7, x % -1, x % 2147483647);
}

function main(): void {
  for (const x of [
    0, -0, 0.25, 6.999999999999999, 7, 7.5, 13.999999999999998, 14, 14.25,
    -7, -7.5, -14, 2147483647, 4294967293, -(2 ** 63), 2 ** 63, 2 ** 95,
    Number.MIN_VALUE, Number.MAX_VALUE, NaN, Infinity, -Infinity,
  ]) remainder(x);
  let calls = 0;
  const boxed: any = { valueOf() { calls++; return 9.5; } };
  console.log(boxed % 7, calls, ("13.5" as any) % 7);
}
main();
