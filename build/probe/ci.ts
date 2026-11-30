// console.log's layout, as Node's util.inspect lays it out (runtime/inspect.c): entries on one line
// up to 80 columns and one per line past them, an array of more than six entries in columns
// (numbers right-aligned), nothing opened below a depth of 2, cycles as [Circular *n] with
// <ref *n>, the quote Node picks for a string and its escapes, a long string split after its
// newlines, the keys that need quotes, holes, a hundred items at most, the collections, promises,
// dates, symbols, functions and classes, accessors, null prototypes, typed arrays and buffers.

// strings: the quote, the escapes
console.log(["it's", 'say "hi"', "both ' and \"", "all ' \" `", "tpl ' \" ${x}", "\\"]);
console.log(["a\nb\tc", "\x0b\x7f\x85\x00\x1b", "\ud800x", "\udc00", "😀", "é", ""]);
// keys
console.log({ $a: 1, _b: 2, c3: 3, "d-e": 4, "": 5, 7: 6, "8x": 7, "é": 8, "it's": 9 });
const sk = Symbol("k"), sq = Symbol("it's");
console.log({ [sk]: 1, plain: 2, [sq]: 3, [Symbol()]: 4 });
// depth: past two levels an object is its constructor's name in brackets, an empty one stays
class Foo { x = 1; }
console.log({ a: { b: { c: { d: 1 } } } }, [[[[1]]]]);
console.log({ a: { b: { c: {} } } }, { a: { b: { c: [] } } }, { a: { b: { c: new Map() } } }, { a: { b: { c: new Map([[1, 2]]) } } });
console.log({ a: { b: { c: new Foo() } } }, { a: { b: { c: Object.create(null) } } }, { a: { b: { c: Object.assign(Object.create(null), { q: 1 }) } } });
console.log({ a: { b: { c: new Set([1]) } } }, { a: { b: { c: new Uint8Array(2) } } }, { a: { b: { c: new Uint8Array(0) } } });
console.log({ m: new Map([[1, { x: { y: { z: 1 } } }]]) });
// cycles
const cyc: { name: string; self?: unknown; arr?: unknown[] } = { name: "c" };
cyc.self = cyc;
cyc.arr = [cyc];
console.log(cyc);
const shared: { z: number; me?: unknown } = { z: 1 };
shared.me = shared;
console.log({ x: shared, y: shared });
console.log([shared, { inner: shared }]);
const ring1: { next?: unknown; id: number } = { id: 1 }, ring2: { next?: unknown; id: number } = { id: 2 };
ring1.next = ring2; ring2.next = ring1;
console.log({ ring1, ring2 });
const plainShared = { s: 1 };
console.log({ p: plainShared, q: plainShared });
// one line up to 80 columns, then one entry per line, nested ones indented
console.log({ alpha: "first value here", beta: "second value here", gamma: "third value" });
console.log({ alpha: "first value here", beta: "second value here", gamma: "third value here!" });
console.log({ outer: { alpha: "first value here", beta: "second value here", gamma: "third" }, n: 1 });
console.log([{ name: "widget", price: 9.99, tags: ["a", "b"] }, { name: "gadget", price: 19.5, tags: [] }]);
console.log({ list: [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]] });
// arrays of more than six entries in columns
console.log([1, 2, 3, 4, 5, 6, 7], ["a", "b", "c", "d", "e", "f", "g"]);
console.log([1.5, -2, 300, 4e21, 5, 6, 7, 8]);
console.log(["a", 1, "bb", 2, "ccc", 3, "dddd"]);
console.log(Array.from({ length: 30 }, (_, i) => i * 3));
console.log({ arr: Array.from({ length: 12 }, (_, i) => i * 1000) });
console.log(Array(8).fill("xxxxxxxxxxxxxxxxxxxx"));
console.log([true, false, null, undefined, 1, "s", -0, NaN]);
console.log(Array.from({ length: 120 }, (_, i) => i));
console.log(Array.from({ length: 101 }, () => "ab"));
// holes and named properties
const sparse: (number | undefined)[] = [1, , 3];
sparse[7] = 8;
console.log(sparse, [, ], new Array(3), [1, , , 4]);
const named: number[] & { extra?: string } = [1, 2];
named.extra = "yes";
console.log(named);
// long strings split after their newlines
const longStr = "x".repeat(90);
console.log({ longStr }, [longStr]);
const multi = "line one is quite a long line here\nline two is also quite long here\nline three";
console.log({ multi });
console.log([multi], { deeper: { multi } });
console.log({ nl: "ends with a newline that is long enough to split\n" });
// collections, promises, dates, symbols
console.log(new Map([["k", { v: 1 }], ["k2", [1, 2]]]), new Set(["a", ["b"]]), new Map(), new Set());
console.log(new WeakMap(), new WeakSet(), [new WeakMap()]);
const rejected = Promise.reject(new RangeError("r"));
rejected.catch(() => {});
console.log(Promise.resolve(1), new Promise(() => {}), [Promise.resolve("x")], { p: Promise.resolve({ v: 1 }) });
console.log(new Date(0), [new Date(86400000)], new Date(NaN), { when: new Date(1e12) });
console.log(Symbol("s"), [Symbol()], { k: Symbol.iterator });
// functions and classes
function named1() {}
class K {}
class Pt { constructor(public x: number, public y: number) {} }
class Sub extends Pt {}
class Stat { static count = 3; }
const fnp = Object.assign(function withProps() {}, { p: 1 });
console.log(named1, () => {}, K, Sub, Stat, fnp);
console.log({ f: function () {}, g: () => {}, h() {} }, [named1.bind(null)]);
console.log(new Pt(1, 2), [new Pt(3, 4)], new K(), new Sub(5, 6));
// accessors, prototypes
console.log({ get a() { return 1; }, set b(v: number) {}, get c() { return 1; }, set c(v: number) {} });
console.log(Object.create(null), Object.assign(Object.create(null), { a: 1 }), Object.create({ inherited: 1 }));
function Ctor(this: { v: number }) { this.v = 1; }
console.log(new (Ctor as unknown as new () => { v: number })());
// typed arrays and buffers
console.log(new Uint8Array([1, 2, 3]), new Float64Array([1.5, -0]), new Int16Array(8), new ArrayBuffer(4));
console.log({ b: new ArrayBuffer(2) }, [new Uint8Array(0)], /re/g, [/x/i]);
// strings at the top level stay raw, the rest of the arguments inspected
console.log("top", 5, "x", { a: "y" }, ["z"], -0, undefined, null);
console.log();
