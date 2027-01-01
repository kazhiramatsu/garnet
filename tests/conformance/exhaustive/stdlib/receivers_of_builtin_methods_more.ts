// @oracle esnext
// A built-in method or getter called on a receiver of another kind: the TypeError names the method and shows the receiver.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const on = (n: string, p: any, ms: string[]): void => { for (const m of ms) { const d = Object.getOwnPropertyDescriptor(p, m)!; const f = d.value ?? d.get; for (const r of [1, {}, undefined]) t(n + "." + m, () => String(f.call(r))); } };
on("Set", Set.prototype, ["add", "has", "delete", "clear", "forEach", "values", "entries", "size", "union", "isSubsetOf"]); on("Map", Map.prototype, ["get", "set", "has", "delete", "clear", "forEach", "keys", "values", "entries", "size"]);
on("WeakMap", WeakMap.prototype, ["get", "set", "has", "delete"]); on("WeakSet", WeakSet.prototype, ["add", "has", "delete"]); on("WeakRef", WeakRef.prototype, ["deref"]); on("FinalizationRegistry", FinalizationRegistry.prototype, ["register", "unregister"]);
on("DataView", DataView.prototype, ["getInt8", "setInt8", "getFloat64", "byteLength", "byteOffset", "buffer"]); on("ArrayBuffer", ArrayBuffer.prototype, ["slice", "byteLength"]); on("SharedArrayBuffer", SharedArrayBuffer.prototype, ["slice", "byteLength"]);
on("Promise", Promise.prototype, ["then", "catch", "finally"]); on("Date", Date.prototype, ["getTime", "toISOString", "getFullYear"]); on("RegExp", RegExp.prototype, ["exec", "test", "toString", "source", "flags", "global"]);
on("Number", Number.prototype, ["toFixed", "toString", "valueOf"]); on("String", String.prototype, ["trim", "valueOf", "at"]); on("Boolean", Boolean.prototype, ["valueOf", "toString"]); on("Symbol", Symbol.prototype, ["toString", "description", "valueOf"]); on("BigInt", BigInt.prototype, ["toString", "valueOf"]); on("Uint8Array", Object.getPrototypeOf(Uint8Array.prototype), ["set", "subarray", "length", "fill", "map", "byteLength"]);
on("Error", Error.prototype, ["toString"]); on("Function", Function.prototype, ["toString"]);
export {};
