// @oracle esnext
// @ts-nocheck
// The expression of `for (let <pattern> of expr)` / `for..in` sees the head's names uninitialized, a closure made in it
// included: its read (even a bare `x;` or `typeof x;`) is a ReferenceError (Session 371, test262
// language/statements/for-of/scope-*-lex-*); a closure in the pattern's default sees the iteration's binding.
let x = "outside";
var p1, p2, p3, p4;
for (let [x] of (p1 = function () { typeof x; }, p2 = function () { x; }, [["inside"]])) { }
for (let { a: x } in (p3 = function () { typeof x; }, { k: 1 })) { }
for (const [x, _ = p4 = function () { return x; }] of [["in"]]) { }
for (const f of [p1, p2, p3]) { try { f(); console.log("no throw"); } catch (e) { console.log(e.constructor.name); } }
console.log(p4(), x);
