// An iterator given to one Map or Set, by defineProperty or by its prototype; and what must not ask an iterator: the Set
// methods (union and the others) and structuredClone read the entries themselves.
const s = new Set<number>([1, 2]);
Object.defineProperty(s, Symbol.iterator, { value: function* () { yield 7; yield 7; }, configurable: true });
const out: number[] = []; for (const x of s) out.push(x);
console.log(out, [...s], Array.from(s), new Set(s).size, s.size);
const m = new Map<string, number>([["a", 1]]);
Object.setPrototypeOf(m, { __proto__: Map.prototype, *[Symbol.iterator]() { yield ["p", 9]; } });
const o2: string[] = []; for (const [k] of m) o2.push(k);
console.log(o2, [...m], new Map(m).get("p"), m.get("a"));
class T extends Set<number> { override *[Symbol.iterator](): SetIterator<number> { yield 1; } }
const a = new T([1, 2, 3]), b = new Set([3, 4]); const anyA: any = a, anyB: any = b;
console.log([...anyA.union(b).values()], [...anyB.union(a).values()], [...anyA.intersection(b).values()], [...anyA.difference(b).values()], anyA.isSubsetOf(b), anyB.isDisjointFrom(a), [...anyA.symmetricDifference(b).values()]);
console.log((Object as any).groupBy(a, (x: number) => (x & 1 ? "odd" : "even")));
console.log(a, structuredClone(a));
