// A method or getter of a built-in prototype called on something else: the TypeError names the method and the receiver.
const t = (n: string, f: () => unknown): void => { try { console.log(n, String(f())); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const getter = (p: any, k: any): any => Object.getOwnPropertyDescriptor(p, k)!.get;
const bad: any[] = [{}, 5, undefined, null, [1], "s", true];
const ai: any = Object.getPrototypeOf([][Symbol.iterator]()), mi: any = Object.getPrototypeOf(new Map().entries()), si: any = Object.getPrototypeOf(new Set().values()), sti: any = Object.getPrototypeOf(""[Symbol.iterator]());
const TA: any = Object.getPrototypeOf(Uint8Array.prototype);
for (const b of bad) {
  const d = b === null ? "null" : Array.isArray(b) ? "array" : typeof b;
  for (const m of ["get", "set", "has", "delete", "clear", "forEach", "keys", "values", "entries"]) t("Map." + m + " " + d, () => (Map.prototype as any)[m].call(b, 1, 2));
  for (const m of ["add", "has", "delete", "clear", "forEach", "values", "entries"]) t("Set." + m + " " + d, () => (Set.prototype as any)[m].call(b, 1));
  for (const m of ["get", "set", "has", "delete"]) t("WeakMap." + m + " " + d, () => (WeakMap.prototype as any)[m].call(b, {}));
  for (const m of ["add", "has", "delete"]) t("WeakSet." + m + " " + d, () => (WeakSet.prototype as any)[m].call(b, {}));
  t("Map.size " + d, () => getter(Map.prototype, "size").call(b)); t("Set.size " + d, () => getter(Set.prototype, "size").call(b));
  t("ai " + d, () => ai.next.call(b)); t("mi " + d, () => mi.next.call(b)); t("si " + d, () => si.next.call(b)); t("sti " + d, () => sti.next.call(b));
  for (const k of ["length", "byteLength", "byteOffset", "buffer"]) t("TA." + k + " " + d, () => getter(TA, k).call(b));
  for (const m of ["fill", "map", "join", "slice", "set", "subarray", "indexOf", "at", "sort", "values"]) t("TA." + m + " " + d, () => TA[m].call(b, 1));
  t("AB.byteLength " + d, () => getter(ArrayBuffer.prototype, "byteLength").call(b)); t("AB.slice " + d, () => (ArrayBuffer.prototype.slice as any).call(b, 1));
  for (const m of ["getTime", "toISOString", "setTime", "getFullYear", "toString", "toJSON"]) t("Date." + m + " " + d, () => (Date.prototype as any)[m].call(b, 1));
  for (const m of ["exec", "test", "toString"]) t("RegExp." + m + " " + d, () => (RegExp.prototype as any)[m].call(b, "a"));
  for (const k of ["flags", "source", "global"]) t("RegExp." + k + " " + d, () => getter(RegExp.prototype, k).call(b));
  for (const m of ["then", "catch", "finally"]) t("Promise." + m + " " + d, () => typeof (Promise.prototype as any)[m].call(b, () => 1));
  for (const m of ["toString", "valueOf", "toFixed", "toPrecision", "toExponential", "toLocaleString"]) t("Number." + m + " " + d, () => (Number.prototype as any)[m].call(b));
  for (const m of ["toString", "valueOf"]) { t("Boolean." + m + " " + d, () => (Boolean.prototype as any)[m].call(b)); t("String." + m + " " + d, () => (String.prototype as any)[m].call(b)); t("Symbol." + m + " " + d, () => (Symbol.prototype as any)[m].call(b)); t("BigInt." + m + " " + d, () => (BigInt.prototype as any)[m].call(b)); t("Function." + m + " " + d, () => typeof (Function.prototype as any)[m].call(b)); }
  t("Symbol.desc " + d, () => getter(Symbol.prototype, "description").call(b));
}
export {};
