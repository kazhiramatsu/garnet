// T18 (no array field involved): the generic class's own instantiations tag `v` a number (an unboxed double);
// the clone Box$number keeps it a value; a parameter typed Box<number> reads the generic class's struct.
class Box<T> {
  v: T;
  constructor(v: T) { this.v = v; }
}
class NumBox extends Box<number> { constructor() { super(41); } }
class NumBox2 extends NumBox { constructor() { super(); } }
function plusOne(b: Box<number>): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += b.v + 1;
  return n;
}
const viaSub = new NumBox2();
const direct = new Box<number>(41);
console.log(plusOne(viaSub), plusOne(direct));
