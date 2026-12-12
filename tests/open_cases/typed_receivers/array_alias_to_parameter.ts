// no cast: an array of A aliased as an array of P, a sibling pushed, the element passed to a parameter typed A
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; name: string = "a"; }
class B extends P { pad: string = "pad"; items: number[] = [7]; }
function head(a: A): string {
  return a.items.length + ":" + String(a.name);
}
const as: A[] = [new A()];
const ps: P[] = as;
ps.push(new B());
let out = "";
for (const a of as) out += head(a) + "," + a.items.length + ";";
console.log(out);
