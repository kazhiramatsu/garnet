// @ts-nocheck
// A method of an object literal keyed by a symbol is named `[description]` ("" for a symbol without one), its
// generator and accessor forms too (Session 371, test262 language/expressions/object/method-definition/fn-name-*).
const named = Symbol("test262"), anon = Symbol();
const o = { id() {}, [anon]() {}, [named]() {}, *[Symbol.iterator]() {}, get [Symbol.for("g")]() { return 1; } };
const g = { *[named]() {} };
const a = { async [named]() {} };
const name = (f) => { const d = Object.getOwnPropertyDescriptor(f, "name"); return [d.value, d.writable, d.enumerable, d.configurable]; };
console.log(name(o.id), name(o[anon]), name(o[named]), name(o[Symbol.iterator]), name(g[named]), name(a[named]), Object.getOwnPropertyDescriptor(o, Symbol.for("g")).get.name);
const f = { [named]: function () {} }, h = { [named]: () => 1 };
console.log(f[named].name, h[named].name);
