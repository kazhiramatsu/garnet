// The built-ins on the global object are writable, configurable and not enumerable (V8's descriptors), `undefined`,
// `NaN` and `Infinity` are fixed; so neither `Object.keys(globalThis)` nor `for..in` over it lists them.
const G: any = globalThis;
const desc = (n: string): string => {
  const d = Object.getOwnPropertyDescriptor(G, n);
  return d ? `${n}=${d.writable},${d.enumerable},${d.configurable}` : `${n}=none`;
};
console.log(["Object", "Array", "Map", "Set", "Promise", "Math", "JSON", "Reflect", "Symbol", "Date", "String", "Number",
  "globalThis", "parseInt", "parseFloat", "isNaN", "isFinite", "undefined", "NaN", "Infinity"].map(desc).join(" "));
const builtins = new Set(["Object", "Array", "Map", "Set", "Promise", "Math", "JSON", "Reflect", "Symbol", "Date", "String",
  "Number", "Boolean", "Function", "BigInt", "WeakMap", "WeakSet", "Proxy", "globalThis", "parseInt", "parseFloat", "isNaN",
  "isFinite", "Iterator", "Uint8Array", "ArrayBuffer", "Atomics"]);
console.log(Object.keys(G).filter((k) => builtins.has(k)).join() || "none listed");
const seen: string[] = [];
for (const k in G) if (builtins.has(k)) seen.push(k);
console.log(seen.join() || "none enumerated", new Uint8Array(1).length, typeof G.Uint8Array);
