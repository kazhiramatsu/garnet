// @ts-nocheck
// A method's or an accessor's computed name is evaluated where its object literal is, in the enclosing function: the
// names it reads are that function's captures (they were left out, and the key read an unset local: a call of
// undefined, a property named "undefined"; Session 371, test262 language/expressions/object/accessor-name-computed-*).
var thrower = function () { throw new RangeError("key"); };
var badKey = Object.create(null);
var name = "dyn", n = 0;
function t(f) { try { const o = f(); console.log("made", Object.keys(o)); } catch (e) { console.log(e.constructor.name); } }
t(function () { return { get [thrower()]() { return 1; } }; });
t(function () { return { set [thrower()](_) {} }; });
t(function () { return { get [badKey]() { return 1; } }; });
t(function () { return { [badKey]() {} }; });
t(function () { return { get [name]() { return 1; }, set [name + "2"](v) {}, [name + "3"]() {}, *[name + "4"]() {}, async [name + "5"]() {} }; });
t(() => ({ get [(n++, name)]() { return n; } }));
console.log(n);
