// @ts-nocheck
// `delete C.name` / `delete C.length` of a class (Session 371, test262 language/statements/using/fn-name-class): the one
// own property goes, whether the class keeps it as its metadata or on the container of its statics; a read then finds
// Function.prototype's.
const C = class {};
console.log(delete C.name, C.hasOwnProperty("name"), JSON.stringify(C.name));
class D { static [Symbol.iterator]() {} static s = 1; }
console.log(delete D.name, D.hasOwnProperty("name"), JSON.stringify(D.name), delete D.length, D.hasOwnProperty("length"), D.s);
const E = class { static [Symbol.iterator]() {} };
console.log(delete E.name, E.hasOwnProperty("name"), Object.getOwnPropertyNames(E).join());
function f() {}
Object.defineProperty(f, "name", { value: "x", configurable: true });
console.log(delete f.name, f.hasOwnProperty("name"), JSON.stringify(f.name));
