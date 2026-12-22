// Class fields that hold objects or undefined by their declared type: what TSAOT_COMPACT_REFS stores in four
// bytes (docs/compact_refs_design.md). Every way such a field is made, read, written, enumerated and kept alive.
// (The classes that are enumerated initialize every field: without an initializer a field's place among the keys
// depends on how the class fields are transpiled.)
class Leaf { constructor(public v: number) {} }
const NONE = new Leaf(0);
class Tree {
  left: Tree | undefined = undefined;
  right: Tree | undefined = undefined;
  leaf: Leaf = NONE;
  tags: string[] = [];
  parent: Tree | undefined = undefined;
  readonly seen: Set<number> = new Set();
  constructor(leaf: Leaf) { this.leaf = leaf; }
  size(): number { return 1 + (this.left?.size() ?? 0) + (this.right === undefined ? 0 : this.right.size()); }
  root(): Tree { let t: Tree = this; while (t.parent !== undefined) t = t.parent; return t; }
  sum(): number { let s = this.leaf.v; if (this.left) s += this.left.sum(); if (this.right != null) s += this.right.sum(); return s; }
}
class Marked extends Tree {
  mark: Leaf | undefined = undefined;
  when: Date = new Date(0);
  by: Map<string, Tree> = new Map();
  table: Float64Array | undefined = undefined;
  constructor(v: number, mark?: Leaf) { super(new Leaf(v)); this.mark = mark; this.by.set("self", this); }
  override size(): number { return super.size() + (this.mark ? 100 : 0); }
}
class Hidden {
  #inner: Leaf | undefined;
  #list: Leaf[] = [];
  static last: Hidden | undefined;
  put(l: Leaf | undefined): void { this.#inner = l; if (l) this.#list.push(l); Hidden.last = this; }
  get inner(): Leaf | undefined { return this.#inner; }
  count(): number { return this.#list.length; }
  has(o: object): boolean { return #inner in o; }
}
function build(d: number, from: number): Tree {
  const t = d % 3 === 0 ? new Marked(from, d > 3 ? new Leaf(-from) : undefined) : new Tree(new Leaf(from));
  if (d > 0) {
    t.left = build(d - 1, from * 2);
    t.right = d % 2 ? build(d - 2 < 0 ? 0 : d - 2, from * 2 + 1) : undefined;
    t.left.parent = t;
    if (t.right) t.right.parent = t;
  }
  t.tags.push("d" + d);
  return t;
}
const show = (label: string, v: unknown): void => console.log(label, v);

const t = build(6, 1);
show("size", t.size()); show("sum", t.sum());
let deep: Tree = t; while (deep.left) deep = deep.left;
show("root", deep.root() === t); show("tags", deep.tags.join()); show("depth leaf", deep.leaf.v);

// tests of a field against every nullish form, of a value kept in a local, of a missing one
const lone = new Tree(new Leaf(7));
show("tests", [lone.left === undefined, lone.left == null, !lone.left, typeof lone.left, lone.left !== undefined, lone.leaf !== undefined, typeof lone.leaf, !!lone.leaf]);
const kept = t.left, none = lone.right;
show("kept", [kept !== undefined && kept.parent === t, none === undefined, none ?? "none", kept ? kept.leaf.v : -1]);
show("chain", [t.left?.left?.leaf.v, lone.left?.left?.leaf.v, t.right?.leaf.v ?? "no right"]);
function pick(a: Tree, n: number): Tree | undefined { let r: Tree | undefined; if (n > 0) r = a.left; if (n > 1) r = a.right; return r; }
show("pick", [pick(t, 0), pick(t, 1) === t.left, pick(t, 2) === t.right]);

// stores: replace, clear, swap, a compound and a conditional one
lone.left = new Marked(8); lone.right = lone.left; lone.left = undefined;
show("swap", [lone.left, lone.right instanceof Marked, lone.right.size()]);
lone.left ??= new Tree(new Leaf(9)); lone.right &&= undefined;
show("compound", [lone.left.leaf.v, lone.right]);
lone.leaf = { v: 11 }; show("plain object behind the class", lone.leaf.v);

// by key, enumerated, copied, serialized
const m = new Marked(3, new Leaf(4)); m.table = Float64Array.of(1.5, 2.5);
const rec = m as unknown as Record<string, unknown>;
show("keys", Object.keys(m).join());
for (const k of ["mark", "table", "left", "leaf", "nothing"]) show("by key " + k, [typeof rec[k], k in m, Object.prototype.hasOwnProperty.call(m, k)]);
rec["mark"] = undefined; show("cleared by key", m.mark); rec["mark"] = new Leaf(5); show("set by key", m.mark!.v);
show("json", JSON.stringify({ ...lone, seen: [...lone.seen] }));
const copy = Object.assign(new Tree(new Leaf(0)), { left: t, tags: ["x"] });
show("assign", [copy.left === t, copy.tags[0], copy.leaf.v]);
show("entries", Object.entries(new Leaf(2)).join("|") + " " + Object.values(lone).length);
const { leaf, left: renamed, ...rest } = m;
show("destructured", [leaf.v, renamed, Object.keys(rest).length, rest.table!.length]);
show("descriptor", [Object.getOwnPropertyDescriptor(m, "when")!.writable, (Object.getOwnPropertyDescriptor(m, "left")!).value]);
show("map field", [m.by.get("self") === m, m.when.getTime(), m.table[1]]);

// private fields, a static, captures, an async function and a generator that keep them
const h = new Hidden(); show("private before", h.inner); h.put(new Leaf(1)); h.put(undefined); h.put(new Leaf(2));
show("private", [h.inner!.v, h.count(), Hidden.last === h, h.has(h), h.has(lone)]);
const readers = [t, lone, m].map((x) => () => x.left);
show("captured", readers.map((f) => f() === undefined));
function* walk(x: Tree | undefined): Generator<number> { if (!x) return; yield* walk(x.left); yield x.leaf.v; yield* walk(x.right); }
show("walk", [...walk(t)].join());

// frozen instances refuse a store, and keep what they hold
const frozen = Object.freeze(new Marked(1, new Leaf(2)));
try { (frozen as { mark: Leaf | undefined }).mark = undefined; } catch (e) { show("frozen", (e as Error).constructor.name); }
show("frozen keeps", frozen.mark!.v);

// a graph that lives through many collections: only its fields keep it
class Cell { next: Cell | undefined; data: number[]; other: Map<string, Cell> | undefined; constructor(n: number) { this.data = [n, n + 1]; } }
show("without an initializer", [new Cell(1).next, new Cell(1).other === undefined, new Cell(2).data.length]);
let head: Cell | undefined; let churn = 0;
for (let i = 0; i < 60000; i++) {
  const c = new Cell(i);
  if (i % 50 === 0) { c.next = head; head = c; } else { churn += c.data[1]; }
}
let n = 0, total = 0; for (let c = head; c !== undefined; c = c.next) { n++; total += c.data[0]; }
show("list", [n, total, churn]);
async function later(x: Tree): Promise<number> { const l = x.left; await Promise.resolve(); x.left = undefined; return (l ? l.leaf.v : -1) + (x.left === undefined ? 0.5 : 0); }
void later(lone).then((v) => { show("async", v); show("after", lone.left); });
