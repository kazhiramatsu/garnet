#!/usr/bin/env bash
# The compact references (docs/compact_refs_design.md), asked for with TSAOT_COMPACT_REFS: a class field whose
# declared type admits heap objects and undefined only takes four bytes, which hold nothing else. A store of another
# value (a cast, a computed key, a call the program does not resolve) is a TypeError that names the field where V8
# stores the value, and what the field held stays.
#   1. the refusals under TSAOT_COMPACT_REFS=all, and what must not be refused;
#   2. without the variable: no such field, the same program as V8 runs it;
#   3. a list: the classes and fields it names, its exceptions, and an entry the program does not have is said;
#   4. a graph kept by such fields alone under a collection at every allocation, freed cells filled.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. scripts/difftest.sh || exit 2
fail=0
PROGRAM='class Leaf { constructor(public v: number) {} }
class Tree {
  next: Tree | undefined;
  leaf: Leaf;
  tags: string[] | undefined;
  constructor(l: Leaf) { this.leaf = l; }
  put(l: Leaf): void { if (l !== undefined && l.v > 1e9) console.log("big"); this.leaf = l; }
  put2(l: Leaf): void { if (l !== undefined && l.v > 2e9) console.log("big"); this.leaf = l; }
}
function poke(o: object, k: string, v: unknown): void { (o as Record<string, unknown>)[k] = v; }
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name + ": " + (e as Error).message.split(" (garnet")[0]); }
}
const t = new Tree(new Leaf(1)); t.next = new Tree(new Leaf(2));
attempt("null by a cast", () => { (t as any).next = null; return t.next; });
attempt("after it", () => t.next!.leaf.v);
attempt("a number by key", () => { poke(t, "next", 5); return t.next; });
attempt("a string by key", () => { poke(t, "tags", "abc"); return t.tags; });
attempt("a function by Reflect.set", () => { Reflect.set(t, "leaf", () => 1); return typeof t.leaf; });
attempt("null by Object.assign", () => { Object.assign(t, { next: null }); return t.next; });
attempt("undefined by key", () => { poke(t, "next", undefined); return t.next; });
attempt("undefined where the type has none", () => { poke(t, "leaf", undefined); return t.leaf; });
attempt("the leaf after it", () => t.leaf.v);
const keys: ("put" | "put2")[] = ["put", "put2"];
attempt("a string through a call by key", () => { t[keys[1]]("leaf" as unknown as Leaf); return t.leaf; });
attempt("an object by key", () => { poke(t, "tags", ["x", "y"]); return t.tags!.length; });
attempt("another class by key", () => { poke(t, "leaf", new Tree(new Leaf(9))); return (t.leaf as any).leaf.v; });'
R="holds objects of the heap or undefined, and receives"
WANT="null by a cast: TypeError: the field 'next' $R null
after it: 2
a number by key: TypeError: the field 'next' $R a primitive
a string by key: TypeError: the field 'tags' $R a string
a function by Reflect.set: TypeError: the field 'leaf' $R a function
null by Object.assign: TypeError: the field 'next' $R null
undefined by key: undefined
undefined where the type has none: TypeError: the field 'leaf' holds an object at every read, and receives undefined
the leaf after it: 1
a string through a call by key: TypeError: the field 'leaf' $R a string
an object by key: 2
another class by key: 9"

# 1. the refusals
TSAOT_COMPACT_REFS=all DT_EXPORT_FLAGS=--strict dt compact_refs_refusals "$PROGRAM" > /dev/null 2>&1
if [[ ! -x build/dt ]]; then echo "[compact-refs] FAIL: the program did not build"; exit 1; fi
grep -q 'ts_cref_load(' build/dt.c || { echo "[compact-refs] FAIL: no compact load in the generated C"; fail=1; }
grep -q 'ts_cref_load_object(' build/dt.c || { echo "[compact-refs] FAIL: no field that holds an object at every read"; fail=1; }
got=$(./build/dt 2>&1)
if [[ "$got" != "$WANT" ]]; then echo "[compact-refs] FAIL: the refusals"; diff <(echo "$WANT") <(echo "$got") | head -30; fail=1; fi

# 1a. a field whose stores prove no more than "an array, or undefined", and whose type leaves undefined out
ARRAYS='class Source { items: number[] | undefined; view: Float64Array | undefined; }
class Box {
  items: number[] = [1];
  view: Float64Array = new Float64Array(2);
  take(s: Source): void {
    if (s.items !== undefined) this.items = s.items;
    if (s.view !== undefined) this.view = s.view;
  }
}
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name + ": " + (e as Error).message.split(" (garnet")[0]); }
}
const s = new Source(), b = new Box(), keep: object[] = [s, b];
s.items = [4, 5]; s.view = new Float64Array(5); b.take(s);
function clear(x: object, k: string): void { Reflect.set(x, k, undefined); }
attempt("undefined for an array", () => { clear(b, "items"); return b.items === undefined; });
attempt("undefined for a typed array", () => { clear(b, "view"); return b.view === undefined; });
attempt("the arrays after it", () => b.items.length + b.view.length + keep.length);'
TSAOT_COMPACT_REFS=all DT_EXPORT_FLAGS=--strict dt compact_refs_arrays "$ARRAYS" > /dev/null 2>&1
got=$(./build/dt 2>&1)
WANT="undefined for an array: TypeError: the array field 'items' receives a value that is not an array
undefined for a typed array: TypeError: the typed-array field 'view' receives a value of another kind
the arrays after it: 9"
if [[ "$got" != "$WANT" ]]; then echo "[compact-refs] FAIL: undefined for an array"; diff <(echo "$WANT") <(echo "$got") | head -30; fail=1; fi

# 1b. well-typed programs that no such field may refuse: types a string, a number or a function has as well (a member
# may be optional, or one of Object's own), and an element that is missing where the type says nothing of it
VALID='interface Len { length: number; label?: string }
interface Printable { toString(): string; label?: string }
interface Owner { hasOwnProperty(k: PropertyKey): boolean }
interface Made { constructor: Function }
interface Options { port?: number; host?: string }
interface Named { name: string; displayName?: string }
interface Token { text: string }
class Holder {
  len: Len | undefined; printable: Printable | undefined; owner: Owner | undefined; made: Made | undefined;
  options: Options | undefined; named: Named | undefined;
}
class Parser {
  token: Token; last: Token; at = 0;
  constructor(readonly tokens: Token[]) { this.token = tokens[0]; this.last = this.token; }
  peek(): Token { return this.tokens[this.at + 1]; }
  next(): void { this.last = this.token; this.token = this.peek(); this.at++; }
}
class Cursor {
  constructor(readonly tokens: Token[], public current: Token, public seen: Token, public done = false) {}
  move(to: number): void {
    const t = this.tokens[to];
    if (t === undefined) this.done = true;
    this.current = t;
    [this.seen] = this.tokens.slice(to);
  }
}
const h = new Holder(), keep: object[] = [h];
h.len = "abc"; h.printable = 5; h.owner = "abc"; h.made = 5; h.named = function foo() { return 1; };
const five: {} = 5; h.options = five;
console.log(h.len.length, h.printable.toString(), h.owner.hasOwnProperty("length"), h.made.constructor === Number, h.options.port, h.named.name);
const p = new Parser([{ text: "a" }, { text: "b" }]); keep.push(p);
let text = "";
while (p.token !== undefined) { text += p.token.text; p.next(); }
console.log(text, p.last.text, p.token, keep.length);
const c = new Cursor(p.tokens, p.tokens[0], p.tokens[1]); keep.push(c);
c.move(1); console.log(c.current.text, c.seen.text, c.done);
c.move(2); console.log(c.current, c.seen, c.done, keep.length);'
out=$(TSAOT_COMPACT_REFS=all DT_EXPORT_FLAGS=--strict dt compact_refs_valid "$VALID" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[compact-refs] FAIL: a well-typed program is refused"; echo "$out" | head -4 | cut -c1-600; fail=1; }
grep -q 'ts_cref_load(' build/dt.c || { echo "[compact-refs] FAIL: the parser's token is not compact"; fail=1; }
UNTYPED='class N { next: N; constructor(next: N) { this.next = next; } }
const n = new N(new N(null)); console.log(n.next.next);'
out=$(TSAOT_UNTYPED=1 TSAOT_COMPACT_REFS=all dt compact_refs_untyped "$UNTYPED" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[compact-refs] FAIL: a program compiled without its types has compact fields"; echo "$out" | head -4 | cut -c1-600; fail=1; }

# 2. not asked for: none, as V8
out=$(DT_EXPORT_FLAGS=--strict dt compact_refs_off "$PROGRAM" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[compact-refs] FAIL: the default differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }
grep -q 'ts_cref' build/dt.c && { echo "[compact-refs] FAIL: the default has a compact field"; fail=1; }

# 3. a list
printf 'Tree   the class\n-Tree.tags   an exception\nGone\n' > build/compact_refs.list
said=$(TSAOT_COMPACT_REFS=build/compact_refs.list analyzer/target/release/tsaot build/dt.json emit 2>&1 >build/compact_refs.c)
[[ "$said" == *"no class for the entry \`Gone\`"* ]] || { echo "[compact-refs] FAIL: an entry the program does not have is not said"; fail=1; }
n=$(grep -cE '^  ts_cref f[0-9]+;' build/compact_refs.c)
[[ "$n" == 2 ]] || { echo "[compact-refs] FAIL: the list gives $n compact fields, not the two of Tree"; fail=1; }

# 4. the collector: a graph only compact fields keep
GRAPH='class Cell { next: Cell | undefined; data: number[]; more: Map<string, Cell> | undefined; constructor(n: number) { this.data = [n, n + 1, n + 2]; } }
let head: Cell | undefined;
for (let i = 0; i < 400; i++) { const c = new Cell(i); if (i % 4 === 0) { c.next = head; head = c; } if (i % 16 === 0) c.more = new Map([["a" + i, new Cell(-i)]]); }
let n = 0, s = 0;
for (let c = head; c !== undefined; c = c.next) { n++; s += c.data[2]; if (c.more) for (const [k, v] of c.more) s += k.length * v.data[0]; }
console.log(n, s);'
out=$(TSAOT_COMPACT_REFS=all DT_EXPORT_FLAGS=--strict dt compact_refs_graph "$GRAPH" 2>&1)
[[ "$out" == *" OK"* ]] || { echo "[compact-refs] FAIL: the graph differs from V8"; echo "$out" | head -4 | cut -c1-600; fail=1; }
want=$(./build/dt 2>&1)
for e in "TSAOT_GC_YOUNG_THRESHOLD=1 TSAOT_GC_ZAP=1" "TSAOT_GC_YOUNG_THRESHOLD=7 TSAOT_GC_PROTECT=1"; do
  got=$(env $e ./build/dt 2>&1)
  [[ "$got" == "$want" ]] || { echo "[compact-refs] FAIL: the graph under $e"; echo "$got" | head -4 | cut -c1-300; fail=1; }
done

if [[ $fail -eq 0 ]]; then echo "[compact-refs] PASS (the refusals; the default as V8; the list; the graph under the collector)"; fi
exit $fail
