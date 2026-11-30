const sym = Symbol("s");
console.log(sym, [sym], { [sym]: 1, k: sym });
console.log(new Date(0), [new Date(0)], new Date(NaN));
console.log(Promise.resolve(1), new Promise(() => { }), [Promise.resolve("x")]);
const rej = Promise.reject(new RangeError("r"));
rej.catch(() => { });
console.log({ get a() { return 1; }, set b(v) { }, get c() { return 1; }, set c(v) { } });
const sparse = [1, , 3];
sparse[7] = 8;
console.log(sparse, [,], new Array(3));
console.log([1, 2, 3, 4, 5, 6, 7], ["a", "b", "c", "d", "e", "f", "g"]);
console.log(Array.from({ length: 30 }, (_, i) => i * 3));
console.log(Array.from({ length: 120 }, (_, i) => i));
class Pt {
    x;
    y;
    constructor(x, y) {
        this.x = x;
        this.y = y;
    }
}
console.log(new Pt(1, 2), [new Pt(3, 4)], Object.create(null), Object.assign(Object.create(null), { a: 1 }));
console.log(function named() { }, () => { }, class K {
}, class extends Pt {
}, async function af() { }, function* gf() { });
const fnp = Object.assign(function withProps() { }, { p: 1 });
console.log(fnp);
console.log(new Map([["k", { v: 1 }]]), new Set(["a", ["b"]]), new WeakMap(), new WeakSet());
console.log([undefined, null, -0, 0, NaN, Infinity, true, "s"]);
console.log({ s: "it's", t: 'q"', n: "a\nb" });
console.log([[1, [2, [3, [4, [5]]]]]]);
const shared = { z: 1 };
console.log({ a: shared, b: shared });
console.log(new Uint8Array([1, 2, 3]), new Float64Array(2), new ArrayBuffer(4));
console.log(/re/g, [/x/i]);
console.log({ "a-b": 1, $c: 2, 3: 4 });
const longStr = "x".repeat(90);
console.log({ longStr });
console.log([longStr]);
console.log("top-level string", 5, "x");
const multi = "line one is quite a long line here\nline two is also quite long here\nline three";
console.log({ multi });
console.log(new Error("plain"));
