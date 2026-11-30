class E extends Error {}
E.prototype.cause = 5;
const e = new E("x"); Object.defineProperty(e, "stack", { value: undefined });
try { console.log(e); } catch (err) { console.log("threw", err.message); }
const a = {}; a.self = a;
console.log({ x: a, y: a });
console.log([a, { z: a }]);
console.log(new ArrayBuffer(3), { b: new ArrayBuffer(2) });
console.log([new ArrayBuffer(2)], { deep: { deeper: { deepest: new ArrayBuffer(1) } } });
console.log(Object.getPrototypeOf({}), class A {}.prototype, Object.getPrototypeOf([]));
function F() {} F.prototype.m = 1;
console.log(new F(), F.prototype);
console.log({ f: function () {}, g: () => {}, h() {}, k: class {} });
const o = { a: 1 }; Object.defineProperty(o, "hidden", { value: 2, enumerable: false });
console.log("%o", o);
console.log("%o", function named() {});
console.log("%o", { m() {} });
console.log([1.5, -2, 300, 4e21, 5, 6, 7, 8]);
console.log(["a", 1, "bb", 2, "ccc", 3, "dddd"]);
console.log(Array(8).fill("xxxxxxxxxxxxxxxxxxxx"));
console.log([[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14]]);
console.log({ arr: Array.from({ length: 12 }, (_, i) => i * 1000) });
