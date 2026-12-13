// BigInt literals in typed code: the decimal, hexadecimal, octal and binary forms, numeric separators, and the
// operators over them. (A reject fixture until BigInt landed; the untyped coverage is coercion/bigint_basics.)
const decimal = 1n;
const hex = 0x2n;
const octal = 0o17n;
const binary = 0b101n;
const separated = 1_000_000n;
const big = 123456789012345678901234567890n;
console.log(decimal + hex, octal, binary, separated, big);
console.log(typeof decimal, -decimal, hex * octal, big / separated, big % 7n, 2n ** 64n);
const zero: bigint = decimal - 1n;
console.log(decimal < hex, hex === 2n, zero ? "truthy" : "falsy", big ? "truthy" : "falsy", `${big}`, String(-0x10n));

let total: bigint = 0n;
for (let i = 0; i < 5; i++) total += BigInt(i) * 3n;
total <<= 4n;
console.log(total, total >> 2n, total & 0xffn, total | 1n, total ^ 0b11n, ~total);

const table: Record<string, bigint> = { one: 1n, byte: 0xffn, wide: 0xffff_ffff_ffff_ffffn };
console.log(Object.keys(table).map((key) => `${key}=${table[key]}`).join(","));

function factorial(n: bigint): bigint {
  return n <= 1n ? 1n : n * factorial(n - 1n);
}
console.log(factorial(25n), Number(factorial(10n)), BigInt.asUintN(8, 257n), BigInt.asIntN(8, 255n));
