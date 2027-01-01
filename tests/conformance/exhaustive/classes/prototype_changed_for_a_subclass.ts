// A method or an accessor that is replaced on a prototype (defineProperty, a computed key, Reflect, delete) is what the
// instances of the subclasses take too.
{
class A { n = 1; get g() { return 1; } m() { return "m"; } viaThis() { return this.m() + this.g; } static s() { return "s"; } static get sg() { return 1; } }
class B extends A { sup() { return super.m() + super.g; } own() { return this.m() + this.g; } static ss() { return super.s() + this.sg; } }
class C extends B { m() { return "c" + super.m(); } }
const a = new A(), b = new B(), c = new C(); const all = () => [a.m(), a.g, a.viaThis(), b.m(), b.g, b.viaThis(), b.sup(), b.own(), c.m(), c.g, c.viaThis(), c.sup(), c.own(), A.s(), B.s(), C.s(), B.ss(), C.ss(), A.sg, B.sg].join();
console.log(all());
Object.defineProperty(A.prototype, "m", { value: () => "M", configurable: true, writable: true }); console.log(all());
Object.defineProperty(A.prototype, "g", { get() { return 2; }, configurable: true }); console.log(all());
Object.defineProperty(A, "s", { value: () => "S", configurable: true }); console.log(all());
Object.defineProperty(A, "sg", { get: () => 7 }); console.log(all());
Object.defineProperty(B.prototype, "m", { value: () => "B", configurable: true }); console.log(all());
}
{
class A { n = 1; get g() { return 1; } m() { return "m"; } viaThis() { return this.m() + this.g; } static s() { return "s"; } }
class B extends A { sup() { return super.m() + super.g; } own() { return this.m() + this.g; } static ss() { return super.s(); } }
class C extends B { m() { return "c" + super.m(); } }
const a = new A(), b = new B(), c = new C(); const all = () => [a.m(), a.g, a.viaThis(), b.m(), b.g, b.viaThis(), b.sup(), b.own(), c.m(), c.g, c.viaThis(), c.sup(), c.own(), A.s(), B.s(), C.s(), B.ss(), C.ss()].join();
console.log(all());
const key = (k: string) => k; const patch = (p: any, k: string, v: any) => { p[key(k)] = v; };
patch(A.prototype, "m", () => "M"); console.log(all()); patch(A, "s", () => "S"); console.log(all()); patch(B.prototype, "m", () => "BM"); console.log(all());
b.m = () => "own"; console.log(all()); delete (B.prototype as any).m; console.log(all());
Object.setPrototypeOf(A.prototype, { late: 5 }); console.log((c as any).late);
}
{
class A { n = 1; get g() { return 1; } }
class B extends A { }
class C extends B { }
const b = new B(), c = new C();
console.log(b.g, c.g); Object.defineProperty(A.prototype, "g", { get() { return 2; } }); console.log(b.g, c.g);
}
{
class A { #v = 1; get v() { return this.#v; } set v(x) { this.#v = x; } bump() { this.v++; this.v += 2; return this.v; } }
class B extends A { two() { return this.v * 2; } set2(n: number) { this.v = n; super.v = n + 1; return super.v; } }
const a = new A(), b = new B(); console.log(a.bump(), b.bump(), b.two(), b.set2(5));
const d = Object.getOwnPropertyDescriptor(A.prototype, "v")!; const log: string[] = [];
Object.defineProperty(A.prototype, "v", { get() { log.push("g"); return d.get!.call(this); }, set(x) { log.push("s" + x); d.set!.call(this, x); }, configurable: true });
console.log(a.bump(), b.bump(), b.two(), b.set2(5), a.v, b.v, log.join()); a.v = 9; b.v = 8; const { v } = b; console.log(v, a["v"], log.length);
delete (A.prototype as any).v; console.log(a.v, b.v); b.v = 3; console.log(Object.keys(b), b.v, b.two());
}
{
class Cell { n = 1; #m = 1; get() { return this.n; } twice() { return this.get() * 2 + this.#m; } }
class Sub extends Cell { get() { return super.get() + 10; } }
const c = new Cell(), s = new Sub(); console.log(c.twice(), s.twice());
Object.defineProperty(Cell.prototype, "twice", { value() { return -1; } });
console.log(c.twice(), s.twice());
}
{
class Cell { n = 1; #m = 1; get() { return this.n; } twice() { return this.get() * 2 + this.#m; } }
class Sub extends Cell { get() { return super.get() + 10; } }
const c = new Cell(), s = new Sub(); console.log(c.twice(), s.twice());
Reflect.defineProperty(Cell.prototype, "twice", { value: () => -1 });
console.log(c.twice(), s.twice());
}
{
class Cell { n = 1; #m = 1; get() { return this.n; } twice() { return this.get() * 2 + this.#m; } }
class Sub extends Cell { get() { return super.get() + 10; } }
const c = new Cell(), s = new Sub(); console.log(c.twice(), s.twice());
Object.defineProperties(Cell.prototype, { twice: { value: () => -1 } });
console.log(c.twice(), s.twice());
}
export {};
