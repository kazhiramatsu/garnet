// @oracle esnext
// The methods of Array.prototype called on null and undefined: which of them name themselves in the TypeError is V8's choice.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const A = Array.prototype as any;
for (const m of ["map", "forEach", "indexOf", "concat", "slice", "push", "pop", "shift", "unshift", "splice", "join", "reverse", "sort", "filter", "some", "every", "reduce", "find", "findIndex", "findLast", "includes", "lastIndexOf", "fill", "copyWithin", "flat", "flatMap", "keys", "values", "entries", "at", "toSorted", "toReversed", "with", "toSpliced", "toString", "toLocaleString"]) { t(m, () => A[m].call(null)); t(m + "2", () => A[m].call(undefined, () => 1)); }
export {};
