// @ts-nocheck
// `class extends P` where P is a Proxy: a constructor when its target is one (Session 371, test262
// language/statements/class/subclass/superclass-*-function). A Proxy of an arrow, an async function or a generator
// is a TypeError before anything reads its `prototype` (no trap runs, the message renders no value through the
// program's code).
const log = [];
const trap = { get(t, k) { log.push(String(k)); return Reflect.get(t, k); } };
for (const target of [() => {}, async function () {}, function* () {}, async function* () {}, ({ m() {} }).m]) {
  try { class A extends new Proxy(target, trap) {} console.log("defined"); } catch (e) { console.log(e.constructor.name); }
}
class Base { constructor() { this.b = 1; } }
class Derived extends new Proxy(Base, {}) {}
console.log(new Derived().b, log.length);
try { class X extends ({ toString() { log.push("toString"); return "x"; } }) {} } catch (e) { console.log(e.constructor.name, log.length); }
