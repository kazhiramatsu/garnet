// Counters and sums that leave the integers a double holds: they stop, or round, where the double does.
function up(from: number, n: number): string { const out: number[] = []; let x = from; for (let i = 0; i < n; i++) { x += 1; out.push(x); } return out.join(); }
function down(from: number, n: number): number { let x = from; for (let i = 0; i < n; i++) x -= 3; return x; }
function fix(n: number): number { let x = 9007199254740990; for (let i = 0; i < n; i++) x++; return x; }
function big(n: number): number { let x = 0; for (let i = 0; i < n; i++) x += 4503599627370497; return x; }
function loop(a: number): number { let c = 0; for (let i = a; i < a + 4; i++) c++; return c; }
console.log(up(9007199254740990, 6)); console.log(down(-9007199254740990, 7)); console.log(fix(6)); console.log(big(5), big(3000)); console.log(loop(9007199254740988));
export {};
