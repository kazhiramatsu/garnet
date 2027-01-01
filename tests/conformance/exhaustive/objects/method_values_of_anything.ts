// A method or a property read as a value from every kind of value, null and undefined among them.
const show = (n: string, f: () => any): void => { try { const v = f(); console.log(n, typeof v, typeof v === "function" ? v.name : String(v)); } catch (e) { console.log(n, String(e)); } };
for (const v of [null, undefined, 5, "s", true, Symbol("q"), 3n, {}, [], () => 1, /x/, new Date(0), new Map(), Object.create(null), { toString: 1 }] as any[]) {
  show("toString", () => v.toString); show("valueOf", () => v.valueOf); show("hasOwnProperty", () => v.hasOwnProperty); show("toLocaleString", () => v.toLocaleString); show("isPrototypeOf", () => v.isPrototypeOf);
  show("propertyIsEnumerable", () => v.propertyIsEnumerable); show("constructor", () => v.constructor); show("map", () => v.map); show("length", () => v.length); show("size", () => v.size); show("name", () => v.name);
  show("call", () => v.call); show("apply", () => v.apply); show("bind", () => v.bind); show("[toString]", () => v["toString"]); show("?.", () => v?.toString); show("get", () => v.get); show("__proto__", () => v.__proto__ === Object.prototype);
  show("has", () => v.has); show("then", () => v.then); show("next", () => v.next); show("source", () => v.source); show("getTime", () => v.getTime); show("description", () => v.description); show("charAt", () => v.charAt); show("toFixed", () => v.toFixed); show("test", () => v.test); show("prototype", () => typeof v.prototype);
}
const p = JSON.parse("{\"a\":1,\"__proto__\":{\"x\":1}}");
const { a, ...r } = p; console.log(JSON.stringify(r), Object.keys(r), Object.keys({ ...p }), JSON.stringify({ ...p }), Object.keys(Object.assign({}, p)), Object.getPrototypeOf(Object.assign({}, p)) === Object.prototype);
console.log(JSON.stringify(structuredClone(p)), Object.keys(Object.fromEntries(Object.entries(p))), JSON.stringify(Object.fromEntries([["__proto__", 1]])));
export {};
