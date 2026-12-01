// @ts-nocheck
// A module namespace object (Session 371, docs/module_linking_design.md): its exports read as data properties of the
// live bindings, a definition succeeds only as what the export already is, Object.freeze is a TypeError, and
// @@toStringTag is an ordinary read-only property.
import * as ns from "./ns_dep";
const show = (k) => { const d = Object.getOwnPropertyDescriptor(ns, k); return d && [d.value, d.writable, d.enumerable, d.configurable, "get" in d]; };
console.log(show("live"), show("fixed"), show("renamed"), show("missing"));
ns.bump();
console.log(show("live"), ns.live);
const tries = [
  ["same", "live", {}],
  ["writable", "live", { writable: true, enumerable: true, configurable: false }],
  ["value same", "live", { value: 2 }],
  ["value other", "live", { value: 3 }],
  ["configurable", "live", { configurable: true }],
  ["not enumerable", "live", { enumerable: false }],
  ["read only", "live", { writable: false }],
  ["accessor", "live", { get() { return 1; } }],
  ["absent", "absent", { value: 1 }],
  ["tag", Symbol.toStringTag, { value: "Module" }],
  ["tag other", Symbol.toStringTag, { value: "module" }],
];
for (const [name, k, d] of tries) {
  let thrown;
  try { Object.defineProperty(ns, k, d); thrown = "no"; } catch (e) { thrown = e.constructor.name; }
  console.log(name, Reflect.defineProperty(ns, k, d), thrown);
}
try { Object.freeze(ns); console.log("frozen"); } catch (e) { console.log("freeze", e.constructor.name); }
console.log(Object.isFrozen(ns), Object.isExtensible(ns), Object.keys(ns), Object.prototype.toString.call(ns));
