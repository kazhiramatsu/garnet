// An integer product or negation may be kept in an integer slot, which has no -0, only when no use
// can tell -0 from +0. `x - c` can: (-0) - 0 is -0.

function minus(a: number, b: number, c: number): number {
  return 1 / (((a & 7) - 4) * (b & 7) - (c & 7));
}
function minusZero(a: number, b: number): number {
  return 1 / (((a & 7) - 4) * (b & 7) - 0);
}
function minusFive(a: number, b: number): number {
  return ((a & 7) - 4) * (b & 7) - 5;
}
function plus(a: number, b: number, c: number): number {
  return 1 / (((a & 7) - 4) * (b & 7) + (c & 7));
}
function from(a: number, b: number, c: number): number {
  return 1 / ((c & 7) - ((a & 7) - 4) * (b & 7));
}

// The negation of an integer in a bitwise operation, the lowest set bit among them.
function lowest(m: number): number {
  return m & -m;
}
function lowestOfInt(m: number): number {
  const i = m | 0;
  return i & -i;
}
function shifted(m: number): number {
  return -(m | 0) >>> 3;
}
function complement(m: number): number {
  const i = m | 0;
  return ~-i;
}
function bits(m: number): number {
  let n = 0;
  for (let i = m | 0; i !== 0; i ^= i & -i) n++;
  return n;
}
// A negation some use of which sees the sign of zero stays a double.
function negated(m: number): number {
  return -(m | 0);
}
function negatedTwice(m: number): number {
  const k = -(m | 0);
  return (k & 7) + 1 / k;
}
function negatedLess(m: number, c: number): number {
  return 1 / (-(m | 0) - (c & 7));
}
function negatedMore(m: number, c: number): number {
  return 1 / (-(m | 0) + (c & 7));
}
function compared(m: number, c: number): boolean {
  return -(m | 0) < (c | 0);
}

function main(): void {
  const zero = Number('0');
  const three = Number('3');
  console.log(minus(three, zero, zero), minusZero(three, zero), minusFive(three, zero));
  console.log(plus(three, zero, zero), from(three, zero, zero));
  const values = [0, 1, 2, 6, -8, 96, 2147483647, -2147483648, 2147483648, 4294967295, 4294967296, 0.5, -0.5, NaN, Infinity];
  for (const v of values) {
    console.log(v, lowest(v), lowestOfInt(v), shifted(v), complement(v), bits(v));
    console.log(negated(v), Object.is(negated(v), -0), negatedTwice(v), negatedLess(v, zero), negatedMore(v, zero), compared(v, three));
  }
}

main();
