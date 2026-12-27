// An iterator that a subclass of Map or Set has of its own, met by the typed paths: a loop, a pattern, `yield*`, `for await`, a
// spread, a copy, Promise.all, in a program that gives nothing an iterator through `any`. With what the constructor calls.
class T extends Set<number> { override *[Symbol.iterator](): SetIterator<number> { yield 1; yield 1; } }
class R extends Map<string, number> { closed = 0; override *[Symbol.iterator](): MapIterator<[string, number]> { try { yield ["x", 1]; yield ["y", 2]; } finally { this.closed++; } } }
const t: Set<number> = new T([5, 6, 7]), plain: Set<number> = new Set([5, 6, 7]);
const r = new R([["a", 1]]), rm: Map<string, number> = r, pm: Map<string, number> = new Map([["a", 1]]);
function* both(): Generator<number> { yield* t; yield* plain; }
console.log([...both()].join());
async function* later(): AsyncGenerator<number> { yield* t; yield* plain; }
function first(m: Map<string, number>): string { for (const [k] of m) return k; return "-"; }
console.log(first(r), first(pm), r.closed);
const [a, b, c] = t, [[k1, v1]] = rm, [p1, ...p2] = plain;
console.log(a, b, c, k1, v1, p1, p2, r.closed);
let n = 0; for (const x of t) { if (x === 1) { n++; continue; } n += 100; } console.log(n);
outer: for (const [k] of rm) { for (const x of plain) { if (x === 6) continue outer; if (k === "y") break outer; } }
console.log(r.closed);
let z: number; [z] = t; console.log(z, r.size, t.size, t.has(5), t.has(1));
const g = (s: ReadonlySet<number>, m: ReadonlyMap<string, number>): string => { let o = ""; for (const x of s) o += x; for (const [k, v] of m) o += k + v; return o; };
console.log(g(t, rm), g(plain, pm));
console.log([...t].length, [...plain].length, new Set(t).size, new Map(rm).size, Math.max(...t), String([...t]));
console.log(t, rm, structuredClone(t), structuredClone(rm));
class S2 extends Set<number> { get size(): number { return 200; } }
console.log(new S2([1]).size, [...new S2([1])].length);
class Seen extends Map<string, number> { static order: string[] = []; constructor(e: [string, number][]) { super(e); Seen.order.push("made"); } override set(k: string, v: number): this { Seen.order.push(k); return super.set(k, v); } }
console.log(new Seen([["p", 1], ["q", 2]]).size, Seen.order.join());
class Bad extends Set<number> { override add(x: number): this { if (x > 1) throw new Error("no " + x); return super.add(x); } }
function* feed(): Generator<number> { try { yield 1; yield 2; yield 3; } finally { console.log("closed"); } }
try { new Bad(feed()); } catch (e) { console.log((e as Error).message); }
class Priv extends Set<number> { #n = 1; override add(x: number): this { return super.add(x + this.#n); } }
try { console.log(new Priv([1]).size); } catch (e) { console.log((e as Error).constructor.name); }
console.log(new Priv().add(1).has(2));
(async () => { const o: number[] = []; for await (const x of later()) o.push(x); for await (const x of t) o.push(x); console.log(o.join()); console.log(await Promise.all(t), await Promise.allSettled(t)); })();
