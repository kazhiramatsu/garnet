// no cast: an override with a narrower parameter (TypeScript's method bivariance); the layouts differ
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; name: string = "a"; }
class B extends P { pad: string = "pad"; items: number[] = [7]; }
class Base { m(x: P): string { return "base" + x.id; } }
class Sub extends Base { m(x: A): string { return x.items.length + ":" + String(x.name); } }
const subs: Base[] = [new Sub(), new Base()];
let out = "";
for (const s of subs) out += s.m(new B()) + "," + s.m(new A()) + ";";
console.log(out);
