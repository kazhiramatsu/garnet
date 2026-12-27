// A `hasOwnProperty` that a class, a literal or a prototype of the program has is the one that is called: Object.prototype's
// answered instead, silently.
class Own { k = 1; hasOwnProperty(k: string): boolean { return k === "x"; } }
const o = new Own(), a: any = o; console.log(o.hasOwnProperty("x"), a.hasOwnProperty("x"), a.hasOwnProperty("k"));
class Keyed<T> { private m = new Map<string, T>(); set(k: string, v: T): this { this.m.set(k, v); return this; } hasOwnProperty(k: PropertyKey): boolean { return this.m.has(String(k)); } }
class Sub extends Keyed<number> { other = 1; } const s = new Sub().set("one", 1); console.log(s.hasOwnProperty("one"), s.hasOwnProperty("other"), (s as object).hasOwnProperty("one"), Object.prototype.hasOwnProperty.call(s, "other"));
const lit = { hasOwnProperty: (k: string): string => "lit " + k, k: 1 }, l: any = lit; console.log(lit.hasOwnProperty("a"), l.hasOwnProperty("b"));
function F(this: any) { this.k = 1; } F.prototype.hasOwnProperty = (): any => "mine"; console.log(new (F as any)().hasOwnProperty("k"));
// what has none answers as before, whatever it is
const plain: Record<string, number> = { p: 1 }, list = [1, 2], fn = (): number => 1, key: string = "p";
console.log(plain.hasOwnProperty(key), plain.hasOwnProperty("q"), list.hasOwnProperty(1), list.hasOwnProperty("length"), list.hasOwnProperty(5), fn.hasOwnProperty("name"), "ab".hasOwnProperty(1), "ab".hasOwnProperty("length"), (5).hasOwnProperty("x"), new Map([[1, 1]]).hasOwnProperty("size"), /a/.hasOwnProperty("lastIndex"), new Date(0).hasOwnProperty("x"), plain?.hasOwnProperty("p"));
const sym = Symbol("s"); console.log(({ [sym]: 1 } as any).hasOwnProperty(sym), (new (class { static q = 1; })() as any).hasOwnProperty("q"), Own.hasOwnProperty("prototype"), new Uint8Array(2).hasOwnProperty(1));
const n: any = Object.create(null); try { n.hasOwnProperty("a"); console.log("answered"); } catch (e) { console.log(e instanceof TypeError); }
const asked: string[] = [], p: any = new Proxy({ z: 1 }, { get(t: any, k) { asked.push(String(k)); return Reflect.get(t, k); } }); console.log(p.hasOwnProperty("z"), asked.join());
for (const u of [undefined, null] as any[]) try { u.hasOwnProperty("a"); console.log("answered"); } catch (e) { console.log((e as Error).constructor.name); }
class M2 extends Map<string, number> { hasOwnProperty(k: string): boolean { return k === "mine"; } } const m2: Map<string, number> = new M2(); console.log(m2.hasOwnProperty("mine"), m2.hasOwnProperty("size"));
export {};
