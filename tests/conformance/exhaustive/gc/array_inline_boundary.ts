// Adjacent three- and four-element literals grow, keep named properties, and
// preserve the difference between a hole and an explicit undefined.
interface Located extends Array<number | undefined> { pos: number }
function triple(i: number): Located {
  const a = [i, , i + 2] as Located;
  a.pos = i;
  return a;
}
function quad(i: number): Located {
  const a = [i, undefined, i + 2, i + 3] as Located;
  a.pos = i;
  return a;
}
const rows: Located[] = [];
for (let i = 0; i < 256; i++) rows.push(triple(i), quad(i));
let sum = 0, present = 0;
for (const a of rows) {
  if (1 in a) present++;
  a.push(a.pos + 9);
  sum += a.shift()! + a.pop()! + a.pos + a.length;
}
const holes = new Array<number>(4);
holes[3] = 17;
console.log(sum, present, holes.length, 0 in holes, holes[3]);
