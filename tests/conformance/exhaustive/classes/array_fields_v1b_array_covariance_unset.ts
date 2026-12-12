// V1b: array covariance between two unrelated classes of one shape; the other class's field is never stored
class Named { items: unknown; }
class Bag { items: number[] = [7, 8]; }
const bags: Bag[] = [new Bag()];
const nameds: Named[] = bags;
nameds.push(new Named());
let out = "";
for (const b of bags) {
  try { out += String(b.items[0]) + ","; } catch (e) { out += (e as Error).constructor.name + ","; }
}
console.log(out);
