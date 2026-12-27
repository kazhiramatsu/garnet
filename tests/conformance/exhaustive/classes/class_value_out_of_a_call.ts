// `new K()` with a K that a call gave makes what K holds. The result type names another class where K is a subclass, or a
// class alike: that one was made, silently.
{
class Host { name = "host"; hello(): string { return "hi " + this.name; } }
function make(n: string): new () => Host { return class extends Host { override name = n; }; }
function make2(n: string): typeof Host { return class extends Host { override name = n; }; }
function make3(n: string) { return class extends Host { override name = n; }; }
const A = make("a"), B = make2("b"), C = make3("c"); console.log(new A().name, new B().name, new C().name, new (make("d"))().name);
console.log([make("e"), make("f")].map((K) => new K().name).join());
}
{
function mk() { return class { x = 1; get(): number { return this.x; } }; }
const K1 = mk(), K2 = mk(), a = new K1(), b = new K2();
console.log(a instanceof K1, a instanceof K2, b instanceof K2, b instanceof K1, a.get() + b.get(), Object.getPrototypeOf(a) === K1.prototype, a.constructor === K1);
class A { v = "a"; } class B { v = "b"; } class C extends A { override v = "c"; }
function pick(n: number) { return n > 0 ? B : A; }
function pickIf(n: number) { if (n > 0) return C; return A; }
const P = pick(1), Q = pick(0), R = pickIf(1), T = pickIf(0); console.log(new P().v, new Q().v, new R().v, new T().v);
const reg = new Map<string, new () => A>([["c", C], ["a", A]]); const L = reg.get("c")!, M = reg.get("a")!; console.log(new L().v, new M().v);
const [N, O] = [C, A] as [typeof A, typeof A]; console.log(new N().v, new O().v);
const holder: { K: typeof A } = { K: C }; const { K } = holder; console.log(new K().v, new holder.K().v);
let V: typeof A = A; V = C; console.log(new V().v);
class Reg { static make: typeof A = C; ctor: typeof A = C; build(): A { return new this.ctor(); } } console.log(new Reg.make().v, new Reg().build().v);
const W: typeof A = (() => C)(), X = Object(C) as typeof A; console.log(new W().v, new X().v);
class Clone { v = 1; dup(): Clone { return new (this.constructor as typeof Clone)(); } } class Clone2 extends Clone { override v = 2; } console.log(new Clone2().dup().v);
class Clone3 { v = 1; dup(): Clone3 { const Ctor = this.constructor as typeof Clone3; return new Ctor(); } } class Clone4 extends Clone3 { override v = 4; } console.log(new Clone4().dup().v);
}
{
class Host { name = "host"; hello(): string { return "hi " + this.name; } }
function make(n: string): new () => Host { return class extends Host { override name = n; more = n + "!"; }; }
const Dyn = make("dyn"), h = new Dyn(), a: any = h;
console.log(a.name, h.name, h.hello(), a.more, Object.keys(h).join());
}
function maybe(yes: boolean): typeof Error | undefined { if (yes) return Error; }
try { const K = maybe(false)!; new K("x"); console.log("made"); } catch (e) { console.log(e instanceof TypeError); }
class Only { a = 1; } function sometimes(yes: boolean): typeof Only | undefined { if (yes) return Only; }
try { const K = sometimes(false)!; console.log(new K().a); } catch (e) { console.log(e instanceof TypeError); }
export {};
