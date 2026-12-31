// What every operator, number method and library function makes of a value typed number that is undefined.
const d: Record<string, number> = { a: 1, b: 2 };
function get(k: string): number { return d[k]; }
function t(f: () => unknown): string { try {
  return String(f());
}
catch (e) {
  return (e as Error).constructor.name;
} }
const u = get("zz");
const xs: number[] = [1];
console.log(1, +u, -u, ~u, +d.zz, +xs[4], +get("a"), typeof +u, [+u, +d.zz], u ** 2, u + 1, 1 + u, u - 1);
console.log(2, t(() => u.toFixed(1)), t(() => d.zz.toString()), t(() => xs[5].toFixed()), t(() => get("a").toFixed(2)), t(() => u.toString(16)), t(() => u.valueOf()), t(() => u.toPrecision(3)), t(() => u.toExponential(1)), t(() => u.toLocaleString()));
let i = get("zz");
i++;
let j = get("zz");
j += 1;
let k = get("zz");
const old = k++;
console.log(3, i, j, k, old, i === j);
let w = get("zz");
w ??= 5;
let z = get("zz");
z ||= 6;
let y = get("zz");
y &&= 7;
console.log(4, w, z, y, u ?? "none", u || "or", u && "and", u ? 1 : 2, !u, !!u, Boolean(u), Number(u));
console.log(5, u == null, u === undefined, u !== undefined, u == undefined, u === u, u !== u, Object.is(u, undefined), u == 0, u < 1, u >= 0, u === NaN);
console.log(6, `${u}`, "" + u, u + "", String(u), JSON.stringify([u]), JSON.stringify({ u }), [u, 1].join("-"), xs.concat(u), Array.of(u), [u].fill(u), new Array(2).fill(u));
console.log(7, Math.floor(u), Math.abs(u), Math.max(1, u), Math.min(u), Math.round(u), Math.sqrt(u), parseInt(u as any), parseFloat(u as any), isFinite(u), "abc".charAt(u), "abc".slice(u), "abc".slice(0, u), "abc".substring(1, u), "abc".at(u), "abc"[u], "a".repeat(u), "abc".charCodeAt(u), "abc".indexOf("b", u), "abc".padEnd(u, "x"), "a,b".split(",", u));
console.log(8, [1, 2, 3].slice(u), [1, 2, 3].slice(0, u), [1, 2, 3].at(u), [1, 2, 3][u], [1, 2, 3].indexOf(2, u), [1, 2, 3].splice(u, 1), [3, 2].with(u, 9), [[1]].flat(u), [1, 2].includes(1, u), [1, 2].lastIndexOf(2, u), [1, 2].copyWithin(0, u), [1, 2].toSpliced(u, 1));
const a = new Array<number>(3);
a[0] = u;
a[get("a")] = u;
console.log(9, a, a.length, new Array(u), t(() => new Array(1.5)), new Uint8Array(u as any).length, new Date(u).getTime(), new Date(2020, u).getTime(), new Date(2020, 1, u).getTime());
const mm = new Map<number, string>([[u, "undef"], [NaN, "nan"]]);
console.log(10, mm.get(u), mm.get(NaN), mm.get(get("q")), mm.size, new Set([u, NaN, undefined]).size);
const oo: Record<number, string> = { 1: "x" };
oo[u] = "k";
console.log(11, oo, oo[u], u in oo);
setTimeout(() => console.log(12, "t"), u);
const big = t(() => BigInt(u));
console.log(13, big, String.fromCharCode(65, u).length, Number(u).toFixed(1), (1.5).toFixed(u), (255).toString(u), Atomics === undefined);
switch (u) {
  case 0:
    console.log("zero");
    break;
  case NaN:
    console.log("nan");
    break;
  default: console.log(14, "default");
}
for (let q = u; q < 3; q++)
  console.log("never");
let r = 0;
while (r < 2) {
  r++;
  if (r === get("zz"))
    console.log("never");
}
console.log(15, r);
