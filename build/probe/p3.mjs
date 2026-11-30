class A {
}
class B extends A {
}
const C = class extends B {
};
const D = (() => class extends A {
})();
console.log(Object.getPrototypeOf(B) === A, Object.getPrototypeOf(B).name, Object.getPrototypeOf(C).name, C.name, D.name, JSON.stringify(D.name));
console.log(typeof Symbol.toStringTag, Object.prototype.toString.call(new Date(0)));
const e = new Error("m");
console.log(Object.getOwnPropertyNames(e).sort().join(","), Object.keys(e).length, e.stack === undefined);
class Plain extends Error {
}
const p = new Plain("x");
console.log(Object.getOwnPropertyNames(p).sort().join(","), p.constructor.name, p.name);
