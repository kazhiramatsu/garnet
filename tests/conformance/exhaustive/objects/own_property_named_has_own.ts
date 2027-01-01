// `hasOwnProperty` and the other methods of Object.prototype where the data names a property so, and where no Object.prototype is behind
// the object: V8 calls what is there, or throws.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name); } };
const names = ["zz", "hasOwn" + "Property", "isPrototype" + "Of", "toStr" + "ing", "propertyIs" + "Enumerable", "toLocale" + "String", "valueOf".slice(0) + ""];
for (const name of names) for (const v of [1, null, "s", true, {}]) {
  const o: any = JSON.parse(JSON.stringify({ [name]: v, a: 1 })); const r: Record<string, unknown> = o; const b: { a: number } = o;
  t(name + " own any", () => o.hasOwnProperty("a")); t(name + " own rec", () => r.hasOwnProperty("a")); t(name + " own typed", () => b.hasOwnProperty("a")); t(name + " isProto", () => o.isPrototypeOf(o)); t(name + " isProto typed", () => b.isPrototypeOf(o)); t(name + " enum", () => o.propertyIsEnumerable("a")); t(name + " enum typed", () => b.propertyIsEnumerable("a"));
  t(name + " str", () => o.toString()); t(name + " str typed", () => b.toString()); t(name + " str rec", () => r.toString()); t(name + " loc", () => o.toLocaleString()); t(name + " loc typed", () => b.toLocaleString()); t(name + " valueOf", () => o.valueOf() === o); t(name + " valueOf typed", () => (b.valueOf() as any) === o); t(name + " String", () => String(o)); t(name + " tpl", () => `${b}`); t(name + " plus", () => "" + (b as any)); t(name + " num", () => +o);
}
const n: any = Object.create(null); n.a = 1; const nr: Record<string, number> = n; const nt: { a: number } = n;
t("null own", () => n.hasOwnProperty("a")); t("null own rec", () => nr.hasOwnProperty("a")); t("null own typed", () => nt.hasOwnProperty("a")); t("null str", () => n.toString()); t("null str typed", () => nt.toString()); t("null String", () => String(n)); t("null isProto", () => n.isPrototypeOf(n)); t("null isProto typed", () => nt.isPrototypeOf(n)); t("null enum typed", () => nt.propertyIsEnumerable("a")); t("null loc typed", () => nt.toLocaleString()); t("null valueOf typed", () => nt.valueOf()); t("null tpl", () => `${nt}`);
t("call", () => Object.prototype.hasOwnProperty.call(n, "a"));
const log: string[] = [];
const px: any = new Proxy({ a: 1 }, { get(t, k, r) { log.push("get " + String(k)); return Reflect.get(t, k, r); }, getOwnPropertyDescriptor(t, k) { log.push("own " + String(k)); return Reflect.getOwnPropertyDescriptor(t, k); } });
t("proxy", () => px.hasOwnProperty("a")); t("proxy no", () => px.hasOwnProperty("b")); console.log(log.join("; "));
t("proxy of null", () => (new Proxy(Object.create(null), {}) as any).hasOwnProperty("a"));
const u: any = undefined, z: any = null;
for (const v of [u, z]) try { v.hasOwnProperty("a"); } catch (e) { console.log((e as Error).message); }
class K { x = 1; static s = 2; } const k: any = new K();
t("class", () => [k.hasOwnProperty("x"), k.hasOwnProperty("y"), (K as any).hasOwnProperty("s"), (K as any).hasOwnProperty("q")]); t("array", () => [[1].hasOwnProperty(0), [1].hasOwnProperty("length"), ([1] as any).hasOwnProperty(1)]); t("string", () => ["ab".hasOwnProperty(1), "ab".hasOwnProperty(2), (5 as any).hasOwnProperty("a")]); t("map", () => new Map().hasOwnProperty("size")); t("fn", () => (() => 1).hasOwnProperty("length"));
const kid = Object.create(Object.create(null)); t("grandchild of null", () => kid.hasOwnProperty("a")); const plain = Object.create({ a: 1 }); t("child", () => plain.hasOwnProperty("a")); Object.setPrototypeOf(k, null); t("relinked", () => k.hasOwnProperty("x"));
export {};
