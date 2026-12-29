class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; name: string = "a"; #q = 5; get g(): string { return this.name + this.items.length; } set s(v: string) { this.name = v; } show(): string { return this.items.length + ":" + String(this.name); } same(o: A): number { return o.#q; } static of(o: A): string { return o.name; } }
class B extends P { pad: string = "pad"; items: number[] = [7]; }
const as: A[] = [new A()]; const ps: P[] = as; ps.push(new B()); let out = "";
const say = (f: () => unknown): void => { try { out += String(f()) + ";"; } catch (e) { out += (e as Error).constructor.name + ";"; } };
const m = new Map<string, P>([["b", new B()], ["a", new A()]]); const n = m as Map<string, A>; const f = (a: A): string => a.show() + a.name; for (const k of ["a", "b"]) say(() => f(n.get(k)!));
console.log(out);
