// Traps that answer a text where the target has a number: get, set, apply, construct, descriptors, a revocable Proxy, a handler in a variable.
const show = (x: unknown): string => `${typeof x} ${String(x)}`;
const list = new Proxy([1, 2], { get: (t, k) => (k === "length" ? 2 : k === "0" ? "7" : Reflect.get(t, k)) as any });
console.log(show(list[0]), show(list[0] + 1), show(list[1] + 1), list.map((x) => x + 1).join());
for (const x of list) console.log(show(x), show(x + 1));
const keyed = new Proxy({} as Record<string, number>, { get: (_t, k) => String(k) as any }); console.log(keyed.size + 1, keyed["a" + 1] + 1, show(keyed.zz));
class P { n = 1; m(): number { return this.n; } } const p = new Proxy(new P(), { get: (t, k, r) => (k === "n" ? "9" : Reflect.get(t, k, r)) as any });
console.log(show(p.n), show(p.n + 1), show(p.m()), show(p.m() + 1));
const f = new Proxy((x: number): number => x + 1, { apply: () => "called" as any }); console.log(show(f(1)), show(f(1) + 1));
const C = new Proxy(P, { construct: () => ({ n: "made" }) as any }); console.log(show(new C().n), show(new C().n + 1));
const nested = new Proxy({ a: { n: 1 } }, { get: () => ({ n: "deep" }) as any }); console.log(show(nested.a.n), show(nested.a.n + 1));
const part = new Proxy({ n: 1 }, { set: (t, k, v) => Reflect.set(t, k, String(v)) }); part.n = 5; console.log(show(part.n), show(part.n + 1));
const revoked = Proxy.revocable({ n: 1 }, { get: () => "r" as any }).proxy; console.log(show(revoked.n), show(revoked.n + 1));
const handler: ProxyHandler<{ n: number }> = { get: () => "h" }; const held = new Proxy({ n: 1 }, handler); console.log(show(held.n + 1));
const trapped = new Proxy({ n: 1 }, { getOwnPropertyDescriptor: () => ({ value: "d", configurable: true, enumerable: true, writable: true }), ownKeys: () => ["n"], get: () => "e" as any });
const copy = { ...trapped }; console.log(show(copy.n + 1)); const { n } = trapped; console.log(show(n + 1)); console.log(show(Object.values(trapped)[0] + 1), show(Object.entries(trapped)[0][1] + 1));
export {};
