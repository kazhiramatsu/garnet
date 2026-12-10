// @ts-nocheck
// A BigInt literal as a property name is the property named by its value's decimal string, as a numeric literal's is:
// an object literal's property and method, a class's method and field, a destructuring pattern's key (Session 371,
// test262 language/expressions/object/literal-property-name-bigint).
const o = { 999999999999999999n: true, 0x10n: "hex", 1n() { return "m"; } };
console.log(Object.keys(o), o["999999999999999999"], o["16"], o["1"]());
class C { 2n() { return "c"; } static 3n = "s"; 4n = "f"; }
console.log(new C()["2"](), C["3"], new C()["4"], Object.keys(new C()));
const { 1n: a, 0b11n: b } = { "1": "one", "3": "three" };
console.log(a, b);
