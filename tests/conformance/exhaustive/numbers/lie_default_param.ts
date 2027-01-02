// A default parameter typed number given a string through `any` (direct and indirect calls, and checked mode).
const w: any = { s: "5", n: null };
function addDefault(x: number = 10): unknown { return x + 1; }
function bothDefault(a: number = 1, b: number = 2): unknown { return [a + 1, b + 1]; }
console.log(addDefault(w.s), addDefault(undefined), addDefault(3));
console.log(bothDefault(w.s, w.n), (addDefault as any)("7"));
export {};
