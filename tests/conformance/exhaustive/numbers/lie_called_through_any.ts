// Functions taking number[], rest ...number[], or { a: number } called through `any` or `Function`.
function first(xs: number[]): unknown { return xs[0] + 1; }
function restSum(...xs: number[]): unknown { return xs[0] + 1; }
function propAdd(o: { a: number }): unknown { return o.a + 1; }
const fAny: any = first;
const rFn: Function = restSum;
const oAny: any = propAdd;
console.log(fAny(["5"]), rFn("5"), oAny({ a: "5" }));
console.log(first([2]), restSum(2), propAdd({ a: 2 }));
export {};
