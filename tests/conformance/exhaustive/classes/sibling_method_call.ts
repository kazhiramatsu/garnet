// no cast, no parameter: a method called on a sibling behind the class's type (an array's covariance)
class P { id: number = 0; }
class A extends P {
  items: number[] = [1, 2];
  name: string = "a";
  show(): string { return this.items.length + ":" + String(this.name); }
}
class B extends P { pad: string = "pad"; items: number[] = [7]; }
const as: A[] = [new A()];
const ps: P[] = as;
ps.push(new B());
let out = "";
for (const a of as) {
  try { out += a.show() + ";"; } catch (e) { out += (e as Error).constructor.name + ";"; }
}
console.log(out);
