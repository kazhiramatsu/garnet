// @ts-nocheck
// An object literal's `__proto__`: the plain form sets the prototype to an object or null and ignores any other
// value (a symbol and a BigInt too: cells with the object selector, Session 371); a computed `["__proto__"]` or a
// dynamic key of that name defines an own property, not a store through Object.prototype's setter (test262
// language/expressions/object/__proto__-value-non-object, __proto__-duplicate-computed).
const proto = {}, own = { z: 1 };
const shape = (o) => [Object.getPrototypeOf(o) === proto, Object.getPrototypeOf(o) === Object.prototype, Object.prototype.hasOwnProperty.call(o, "__proto__")];
console.log(shape({ __proto__: proto }));
for (const v of [1, "s", true, undefined, Symbol("x"), 10n]) console.log(typeof v, shape({ __proto__: v }));
console.log(Object.getPrototypeOf({ __proto__: null }));
const a = { __proto__: proto, ["__proto__"]: {}, ["__proto__"]: own };
console.log(shape(a), a.__proto__ === own);
const k = "__pro" + "to__";
const b = { [k]: own };
console.log(shape(b), b.z, b.__proto__ === own, Object.keys(b));
const c = { __proto__: proto, [k]: 5, x: 1 };
console.log(shape(c), c.__proto__, Object.keys(c));
