// @ts-nocheck
// A function's own `prototype` that is not an object (Session 371, test262 language/expressions/async-generator/
// default-proto): `undefined` stays an own property (writable, not enumerable, not configurable) and can be written
// again; `new`, a generator call and Reflect.construct's newTarget take the intrinsic default for any value that is not
// an Object (a Symbol and a BigInt included).
function f() {}
f.prototype = undefined;
console.log(f.hasOwnProperty("prototype"), JSON.stringify(Object.getOwnPropertyDescriptor(f, "prototype")), Object.getOwnPropertyNames(f).join(), "prototype" in f);
console.log(Object.getPrototypeOf(new f()) === Object.prototype);
f.prototype = 1;
console.log(f.prototype, Object.getPrototypeOf(new f()) === Object.prototype);
f.prototype = Symbol();
console.log(Object.getPrototypeOf(new f()) === Object.prototype);
f.prototype = 10n;
console.log(Object.getPrototypeOf(new f()) === Object.prototype);
try { delete f.prototype; console.log("deleted"); } catch (e) { console.log(e.constructor.name, f.hasOwnProperty("prototype")); }
const g = function* () {};
const GeneratorPrototype = Object.getPrototypeOf(g.prototype);
for (const v of [undefined, null, false, "", Symbol(), 1, 2n]) {
  g.prototype = v;
  console.log(Object.getPrototypeOf(g()) === GeneratorPrototype);
}
const ag = async function* () {};
const AsyncGeneratorPrototype = Object.getPrototypeOf(ag.prototype);
ag.prototype = undefined;
ag.prototype = Symbol();
console.log(Object.getPrototypeOf(ag()) === AsyncGeneratorPrototype);
class K { constructor() { this.v = 1; } }
const NT = function () {};
NT.prototype = Symbol();
const k = Reflect.construct(K, [], NT);
console.log(Object.getPrototypeOf(k) === Object.prototype, k.v);
const o = Reflect.construct(function () {}, [], NT);
console.log(Object.getPrototypeOf(o) === Object.prototype);
