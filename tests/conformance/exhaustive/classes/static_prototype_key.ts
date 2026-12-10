// @oracle esnext
// @ts-nocheck
// A static member whose computed name is "prototype" (a literal or a value): the class's own `prototype` is neither
// writable nor configurable, and defining a method, an accessor or a field over it is a TypeError where the class is
// defined (Session 371, test262 language/computed-property-names/class/static/*-prototype). Another name is defined.
const cases = [
  () => { class C { static ["prototype"]() {} } return C; },
  () => { class C { static get ["prototype"]() { return 1; } } return C; },
  () => { class C { static set ["prototype"](v) {} } return C; },
  () => { class C { static *["prototype"]() {} } return C; },
  () => { const x = "prototype"; return class { static [x] = 42; }; },
  () => { const x = "prototype"; return class { static [x]; }; },
  () => { const x = "proto" + "type"; class C { static [x]() {} } return C; },
  () => { const x = { toString() { return "prototype"; } }; class C { static [x]() {} } return C; },
];
for (const f of cases) { try { f(); console.log("defined"); } catch (e) { console.log(e.constructor.name); } }
let n = 0;
try { class D { static [(n++, "a")]() {} static ["prototype"]() {} static [(n++, "b")]() {} } } catch (e) { console.log(e.constructor.name, n); }
class E { static ["prototype2"]() { return 2; } static [("x" + 1)] = 3; ["prototype"]() { return "instance"; } }
console.log(E.prototype2(), E.x1, new E().prototype(), typeof E.prototype);
