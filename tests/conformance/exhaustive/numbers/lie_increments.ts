// `x++` of a value that an `any` gives a number is ToNumber of it and one more; a sum with `+y` is a sum
const row: any = JSON.parse('{"n":"5","z":null,"o":{"valueOf":1},"b":true}');
function count(x: number): string { const was = x++; return String(was) + " " + typeof was + " " + String(x); }
function down(x: number): string { const was = x--; ++x; x += 1; return String(was) + " " + String(x); }
function both(x: number, y: number): string { return String(x + +y) + " " + String(x + -y) + " " + String(+x + +y) + " " + String(x - +y) + " " + String(1 + x) + " " + String(x + 1); }
for (const v of [row.n, row.z, row.b, row.missing, 3, "x"]) console.log(count(v), "|", down(v), "|", both(v, 2), "|", both(2, v), "|", both(v, v));
let shared: number = 3; function store(v: number): void { shared = v; }
function add(p: number): number { const was: number = p--; return shared + +was; } console.log(add(3)); store(row.n); console.log(add(3)); store(4); console.log(add(3));
class C { n: number = 1; at: number[] = [1]; } const c = new C(); function bump(k: C): string { k.n++; k.at[0]++; return String(k.n) + " " + String(k.at[0]); }
console.log(bump(c)); (c as any)[row.n === "5" ? "n" : "m"] = row.n; console.log(bump(c));
export {};
