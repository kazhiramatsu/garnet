// V3: array covariance inside one hierarchy puts a sibling in an A[]; a function's parameter typed A reads it
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; }
class B extends P { items: string = "hello"; }
function head(a: A): string {
  let s = "";
  for (let i = 0; i < 1; i++) s += String(a.items[i]);
  return s;
}
const as: A[] = [new A()];
const ps: P[] = as;
ps.push(new B());
let out = "";
for (const a of as) out += head(a) + ",";
console.log(out);
