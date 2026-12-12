// V4: a downcast that is wrong for one value (`p as A` of a B), passed to a parameter typed A
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; }
class B extends P { items: string = "hello"; }
function head(a: A): string {
  let s = "";
  for (let i = 0; i < 1; i++) s += String(a.items[i]);
  return s;
}
const ps: P[] = [new A(), new B()];
let out = "";
for (const p of ps) out += head(p as A) + ",";
console.log(out);
