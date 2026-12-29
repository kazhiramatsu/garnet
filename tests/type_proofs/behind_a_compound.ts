class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; name: string = "a"; #q = 5; get g(): string { return this.name + this.items.length; } set s(v: string) { this.name = v; } show(): string { return this.items.length + ":" + String(this.name); } same(o: A): number { return o.#q; } static of(o: A): string { return o.name; } }
class B extends P { pad: string = "pad"; items: number[] = [7]; }
const as: A[] = [new A()]; const ps: P[] = as; ps.push(new B()); let out = "";
const say = (f: () => unknown): void => { try { out += String(f()) + ";"; } catch (e) { out += (e as Error).constructor.name + ";"; } };
function f(a: A): string { a.id += 1; a.name += "x"; a.items = [3]; return a.name + a.id + JSON.stringify(a); } for (const a of as) say(() => f(a));
console.log(out);
