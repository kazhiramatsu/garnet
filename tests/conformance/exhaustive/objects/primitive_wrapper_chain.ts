// @ts-nocheck
// A primitive's property write and its iteration go through its wrapper's prototype (Session 371, test262
// language/types/reference/put-value-prop-base-primitive, language/expressions/yield/star-in-rltn-expr): a setter or a
// Proxy's set trap on the chain runs with the primitive as the receiver, anything else is a TypeError (a Symbol's too,
// it was ignored); an iterator a program gives Number.prototype or Boolean.prototype is what for..of, a spread, a
// pattern and yield* take.
let traps = 0;
const spy = new Proxy({}, { set(t, k, v, r) { traps++; console.log("trap", String(k), v, typeof r); return true; } });
Object.setPrototypeOf(Number.prototype, spy);
(0).p = null;
Object.setPrototypeOf(Boolean.prototype, spy);
true.q = 1;
console.log(traps);
Object.setPrototypeOf(Number.prototype, Object.prototype);
Object.setPrototypeOf(Boolean.prototype, Object.prototype);
Object.defineProperty(String.prototype, "acc", { set(v) { console.log("setter", typeof this, v); }, configurable: true });
"s".acc = 9;
for (const f of [() => { "s".other = 1; }, () => { Symbol("d").z = 1; }, () => { "abc".length = 1; }, () => { (10n).w = 1; }]) {
  try { f(); console.log("no throw"); } catch (e) { console.log(e.constructor.name, e.message); }
}
Boolean.prototype[Symbol.iterator] = function* () { yield this.valueOf(); };
Number.prototype[Symbol.iterator] = function* () { for (let i = 0; i < this; i++) yield i; };
function* g() { yield* ("a" in { a: 1 }); }
console.log([...g()].join(), [...4].join(), [...true].join());
for (const x of 2) console.log("of", x);
const [a, b] = 3;
console.log(a, b);
try { for (const x of Symbol()) {} } catch (e) { console.log(e.constructor.name); }
