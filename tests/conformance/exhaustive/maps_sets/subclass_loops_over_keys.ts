// A `for..of` over `keys()`, `values()` or `entries()` of a receiver typed as a Map or Set: the cursor walked the cell where a
// subclass redefines the method.
class Values extends Set<number> { override values(): SetIterator<number> { return new Set([99]).values(); } override keys(): SetIterator<number> { return new Set([98]).values(); } }
class Keys extends Map<string, number> { override keys(): MapIterator<string> { return new Map([["k", 1]]).keys(); } override entries(): MapIterator<[string, number]> { return new Map([["e", 5]]).entries(); } }
class Each extends Map<string, number> { override forEach(f: (v: number, k: string, m: Map<string, number>) => void): void { f(0, "each", this); } }
const show = (name: string, f: () => unknown): void => { try { console.log(name, JSON.stringify(f())); } catch (e) { console.log(name, String(e)); } };
const setKeys = (s: Set<number>): number[] => { const o: number[] = []; for (const k of s.keys()) o.push(k); return o; };
const setValues = (s: Set<number>): number[] => { const o: number[] = []; for (const k of s.values()) o.push(k); return o; };
const setAll = (s: Set<number>): number[] => { const o: number[] = []; for (const k of s) o.push(k); return o; };
const mapKeys = (m: Map<string, number>): string[] => { const o: string[] = []; for (const k of m.keys()) o.push(k); return o; };
const mapEntries = (m: Map<string, number>): string[] => { const o: string[] = []; for (const [k] of m.entries()) o.push(k); return o; };
const mapValues = (m: Map<string, number>): number[] => { const o: number[] = []; for (const v of m.values()) o.push(v); return o; };
const mapEach = (m: Map<string, number>): string[] => { const o: string[] = []; m.forEach((v, k) => { o.push(k + v); }); return o; };
const v = new Values([1, 2]), k = new Keys([["a", 1]]), e = new Each([["a", 1]]);
show("set keys", () => [setKeys(v), setKeys(new Set([5]))]);
show("set values", () => [setValues(v), setValues(new Set([5]))]);
show("set all", () => [setAll(v), setAll(new Set([5]))]);
show("map keys", () => [mapKeys(k), mapKeys(new Map([["x", 1]]))]);
show("map entries", () => [mapEntries(k), mapEntries(new Map([["x", 1]]))]);
show("map values", () => [mapValues(k), mapValues(new Map([["x", 1]]))]);
show("map each", () => [mapEach(e), mapEach(new Map([["x", 1]]))]);
show("spread of calls", () => [[...v.keys()], [...v.values()], [...k.entries()], [...k.keys()], [...k]]);
