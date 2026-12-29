// a downcast that is wrong for one value, passed to a parameter typed with the class; the layouts differ
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; name: string = "a"; }
class B extends P { pad: string = "pad"; items: number[] = [7]; }
function head(a: A): string {
  return a.items.length + ":" + String(a.name);
}
const ps: P[] = [new A(), new B()];
let out = "";
for (const p of ps) out += head(p as A) + ",";
console.log(out);
