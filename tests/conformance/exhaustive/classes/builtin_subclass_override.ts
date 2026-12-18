// A subclass of Map, Set or Array that redefines a member, called through a receiver typed with the builtin: the
// typed call went to the builtin's own entry (a typed probe of the cell's kind, which a subclass instance shares),
// and the override never ran (a DefaultMap's `get`, a counting Set's `has`, an Array subclass's `push`, a `size`
// getter), silently, on main before Session 374 as well. Such a name now takes the call by name. Session 374's review.
class DefaultMap extends Map<string, number> {
  get(k: string): number { return super.get(k) ?? 0; }
  get size(): number { return super.size * 10; }
}
class CountingSet extends Set<number> {
  hits = 0;
  has(v: number): boolean { this.hits++; return super.has(v); }
}
class Stack extends Array<number> {
  push(...xs: number[]): number { return super.push(...xs.map((x) => x * 10)); }
}
function read(m: Map<string, number>, k: string): number | undefined { return m.get(k); }
function size(m: Map<string, number>): number { return m.size; }
function probe(s: Set<number>, v: number): boolean { return s.has(v); }
function add(a: number[], v: number): number { return a.push(v); }
function main(): void {
  const d = new DefaultMap(); d.set("a", 1);
  console.log(d.get("zz"), read(d, "zz"), read(d, "a"), size(d), d.size);
  const plain = new Map<string, number>([["a", 1]]);
  console.log(read(plain, "zz"), read(plain, "a"), size(plain));
  const cs = new CountingSet([1, 2]);
  console.log(probe(cs, 2), probe(cs, 5), cs.hits, probe(new Set([7]), 7));
  const st = new Stack();
  add(st, 1); add(st, 2);
  const arr: number[] = [];
  add(arr, 3);
  console.log(JSON.stringify(Array.from(st)), JSON.stringify(arr));
}
main();
