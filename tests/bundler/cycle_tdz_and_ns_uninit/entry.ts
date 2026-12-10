// @ts-nocheck
// A1/A2: Self-imported class/default TDZ and uninitialized module namespace internals.
import dflt, { C as ClsAlias } from "./entry";
import * as ns from "./entry";

const checkErr = (label, fn) => {
  try {
    const r = fn();
    console.log(label, "ok:", r);
  } catch (e) {
    console.log(label, e.name);
  }
};

checkErr("typeof-cls", () => typeof ClsAlias);
checkErr("typeof-dflt", () => typeof dflt);
checkErr("ns-get-let", () => ns.local1);
checkErr("ns-get-cls", () => ns.C);
checkErr("ns-get-dflt", () => ns.default);
checkErr("ns-hasOwn", () => Object.prototype.hasOwnProperty.call(ns, "local1"));
checkErr("ns-gopd", () => Object.getOwnPropertyDescriptor(ns, "local1"));
checkErr("ns-propEnum", () => Object.prototype.propertyIsEnumerable.call(ns, "local1"));
checkErr("ns-keys", () => Object.keys(ns));
checkErr("ns-forin", () => {
  const ks = [];
  for (const k in ns) ks.push(k);
  return ks.join(",");
});
console.log("ns-reflect-del:", Reflect.deleteProperty(ns, "local1"));
checkErr("ns-del-strict", () => {
  delete ns.local1;
});
console.log("var-hoisted:", ns.hoistedVar);

export let local1 = 23;
export var hoistedVar: any = 99;
export class C {}
export default 42;

console.log("after:", typeof ClsAlias, dflt, ns.local1, ns.default, Object.keys(ns).join(","));
