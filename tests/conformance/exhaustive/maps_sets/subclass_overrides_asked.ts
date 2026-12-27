// A subclass of Map, Set, WeakMap or WeakSet that redefines `set`, `add` or its iterator: the constructor put the entries in
// before the instance had its prototype, so it called the built-in method; a spread, Array.from and everything built on
// them walked the entries of the cell and never asked the iterator. All of it silent.
class Upper extends Set<string> { override add(x: string): this { return super.add(x.toUpperCase()); } }
class Log extends Map<string, number> { override set(k: string, v: number): this { return super.set(k + "!", v); } }
class Rows extends Map<string, number> { override *[Symbol.iterator](): MapIterator<[string, number]> { yield ["only", 1]; } }
class Items extends Set<number> { override *[Symbol.iterator](): SetIterator<number> { yield 7; yield 8; } }
class Entries extends Map<string, number> { override entries(): MapIterator<[string, number]> { return new Map([["e", 5]]).entries(); } }
class Values extends Set<number> { override values(): SetIterator<number> { return new Set([99]).values(); } override keys(): SetIterator<number> { return new Set([98]).values(); } }
class Sub extends Upper { }
class Field extends Set<number> { seen: number[] = []; override add(x: number): this { if (this.seen !== undefined) this.seen.push(x); return super.add(x); } }
class K { constructor(readonly n: number) {} }
class WM extends WeakMap<K, number> { override set(k: K, v: number): this { return super.set(k, v * 2); } }
class WS extends WeakSet<K> { static n = 0; override add(k: K): this { WS.n++; return super.add(k); } }
const show = (name: string, f: () => unknown): void => { try { console.log(name, JSON.stringify(f())); } catch (e) { console.log(name, String(e)); } };
const spreadMap = (m: Map<string, number>): [string, number][] => [...m];
const fromMap = (m: Map<string, number>): [string, number][] => Array.from(m);
const loopMap = (m: Map<string, number>): string[] => { const out: string[] = []; for (const [k, v] of m) out.push(k + v); return out; };
const spreadSet = (s: Set<number>): number[] => [...s];
const loopSet = (s: Set<number>): number[] => { const out: number[] = []; for (const v of s) out.push(v); return out; };
const spreadRead = (s: ReadonlySet<number>): number[] => [0, ...s, 1];
const iter = (s: Iterable<number>): number[] => [...s];
const anySpread = (s: any): any[] => [...s];
function rest(...xs: number[]): number { return xs.length; }
const plainMap = new Map<string, number>([["a", 1], ["b", 2]]), plainSet = new Set<number>([1, 2, 3]);
show("set add", () => { const s = new Upper(["a", "b"]); return [s.has("A"), s.has("a"), s.size]; });
show("sub", () => { const s = new Sub(["a", "b"]); return [s.has("A"), s.size]; });
show("sub from set", () => [...new Sub(new Set(["x"])).values()]);
show("map set", () => [...new Log([["a", 1]]).keys()]);
show("map from map", () => [...new Log(plainMap).keys()]);
show("field", () => { const s = new Field([1, 2]); s.add(3); return [s.seen, s.size]; });
show("weak", () => { const k = new K(1); return [new WM([[k, 4]]).get(k), new WS([k]).has(k), WS.n]; });
const rows = new Rows([["a", 1], ["b", 2]]), items = new Items([1, 2, 3]);
show("map spread", () => [spreadMap(rows), spreadMap(plainMap)]);
show("map from", () => [fromMap(rows), fromMap(plainMap)]);
show("map loop", () => [loopMap(rows), loopMap(plainMap)]);
show("map copy", () => [new Map(rows).size, new Map(plainMap).size]);
show("map size", () => [rows.size, [...rows.entries()].length]);
show("set spread", () => [spreadSet(items), spreadSet(plainSet)]);
show("set loop", () => [loopSet(items), loopSet(plainSet)]);
show("set read", () => [spreadRead(items), spreadRead(plainSet)]);
show("set iterable", () => [iter(items), iter(plainSet)]);
show("set any", () => [anySpread(items), anySpread(plainSet), anySpread(rows)]);
show("set from", () => [Array.from(items), Array.from(items, (x) => x + 1), Array.from(plainSet)]);
show("set copy", () => [...new Set(items)]);
show("set args", () => [rest(...items), Math.max(...items), Math.max(...plainSet)]);
show("pattern", () => { const [a, ...b] = items; const [[k]] = rows; return [a, b, k]; });
show("entries", () => { const e = new Entries([["a", 1]]); return [[...e], [...e.entries()], Object.fromEntries(e), Object.fromEntries(e.entries())]; });
show("values", () => { const e = new Values([1]); return [[...e], [...e.values()], [...e.keys()], Array.from(e)]; });
show("from entries", () => [Object.fromEntries(rows), Object.fromEntries(plainMap)]);
show("generator", () => { function* g(): Generator<number> { yield* items; yield* plainSet; } return [...g()]; });
show("typed array", () => [Array.from(new Uint8Array(items)), Array.from(Uint8Array.from(items)), Array.from(new Uint8Array(plainSet))]);
show("concat", () => ([] as number[]).concat([...items], ...[plainSet].map((s) => [...s])));
show("forEach", () => { let n = 0; items.forEach((v) => { n += v; }); return n; });
show("push", () => { const a: number[] = []; a.push(...items); a.push(...plainSet); return a; });
Promise.all(new (class extends Set<number> { override *[Symbol.iterator](): SetIterator<number> { yield 42; } })([1, 2])).then((v) => console.log("all", JSON.stringify(v)));
const odd: any = new Set([1]); odd[Symbol.iterator] = function* () { yield "own"; };
show("own iterator", () => [[...odd], Array.from(odd), new Set(odd).size, [...new Set(odd)]]);
const om: any = new Map([[1, 2]]); om[Symbol.iterator] = function* () { yield [3, 4]; };
show("own map iterator", () => [[...om], [...new Map(om)], Object.fromEntries(om)]);
show("reflect", () => { const s: any = Reflect.construct(Set, [["q"]], Upper); return [s instanceof Upper, s.has("Q")]; });
