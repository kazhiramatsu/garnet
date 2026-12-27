// `abstract get x()` may be implemented by a field, a parameter property or an accessor. The parent's methods read it by
// name then: they called the getter of another subclass on the instance, silently, or a function that was not there.
{
abstract class Host { abstract get name(): string; hello(): string { return "hi " + this.name; } }
class Holds extends Host { name = "a"; }
class Gives extends Host { get name(): string { return "b"; } }
const all: Host[] = [new Holds(), new Gives()];
for (const h of all) console.log(h.hello(), h.name);
}
{
abstract class Shape { abstract get area(): number; abstract set area(v: number); abstract readonly kind: string; describe(): string { this.area = this.area + 1; return this.kind + this.area; } }
class Fixed extends Shape { area = 1; readonly kind = "fixed"; }
class Param extends Shape { readonly kind = "param"; constructor(public area: number) { super(); } }
class Both extends Shape { readonly kind = "both"; #a = 5; get area(): number { return this.#a; } set area(v: number) { this.#a = v * 2; } }
for (const s of [new Fixed(), new Param(3), new Both()] as Shape[]) console.log(s.describe(), s.area);
interface Named { readonly name: string }
abstract class A { abstract get name(): string; }
class B extends A implements Named { override readonly name: string = "b"; }
class C extends B { }
const show = (a: A): string => a.name, named = (n: Named): string => n.name;
console.log(show(new B()), named(new B()), show(new C()), Object.keys(new C()).join());
abstract class Opt { abstract get v(): number | undefined; has(): boolean { return this.v !== undefined; } }
class OptF extends Opt { v: number | undefined; }
class OptG extends Opt { v = 4; }
console.log(new OptF().has(), new OptG().has(), new OptG().v);
abstract class Gen<T> { abstract get value(): T; twice(): T[] { return [this.value, this.value]; } }
class Num extends Gen<number> { value = 7; } class Str extends Gen<string> { constructor(public value: string) { super(); } }
console.log(new Num().twice().join(), new Str("s").twice().join());
}
{
abstract class Host { abstract get name(): string; abstract get count(): number; hello(): string { return "hi " + this.name + this.count; } }
function make(n: string): new () => Host { return class extends Host { name = n; count = n.length; }; }
class Got extends Host { get name(): string { return "got"; } get count(): number { return 0; } }
const Dyn = make("dyn"); for (const h of [new Dyn(), new Got()] as Host[]) console.log(h.hello(), h.name, h.count);
}
{
abstract class Counter { abstract get n(): number; abstract set n(v: number); bump(): number { this.n += 2; this.n++; ++this.n; return this.n; } peek(): string { const { n } = this; return n + "/" + this["n"]; } }
class Plain extends Counter { n = 1; }
class Loud extends Counter { #v = 10; get n(): number { return this.#v; } set n(v: number) { console.log("set", v); this.#v = v; } }
for (const c of [new Plain(), new Loud()] as Counter[]) console.log(c.bump(), c.peek());
class Deep extends Plain { twice(): number { return this.n * 2; } }
const d = new Deep(); d.n = 6; console.log(d.twice(), d.bump(), Object.keys(d).join(), "n" in d, "n" in Counter.prototype);
abstract class Mid extends Counter { abstract override get n(): number; abstract override set n(v: number); }
class End extends Mid { constructor(public n: number) { super(); } }
console.log(new End(4).bump(), (new End(5) as Mid).n);
abstract class Lazy { abstract get list(): string[]; size(): number { return this.list.length; } first(): string { return this.list[0] ?? "none"; } }
class L1 extends Lazy { list: string[] = ["a", "b"]; } class L2 extends Lazy { get list(): string[] { return ["z"]; } } class L3 extends L1 { override list = ["q"]; }
console.log(([new L1(), new L2(), new L3()] as Lazy[]).map((l) => l.first() + l.size()).join());
}
export {};
