// JSON.stringify of values made at random: texts of one and two bytes a character, names that need escapes, integer keys,
// class instances, holes, numbers of every length, with and without an indentation.
let seed = 12345; const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const hash = (s: string): number => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return h; };
const texts = ["", "a", "abc", "plain words of text", "with \"quotes\" and \\ back", "line\nbreak\ttab", "\u0001\u001f\u007f\u0080", "été", "日本語のテキスト", "emoji 😀 pair", "\ud800 alone", "tail \udfff", "x".repeat(15), "x".repeat(16), "x".repeat(17) + "\"", "y".repeat(31) + "é", "z".repeat(40) + "\n" + "w".repeat(40), "a\u2028b\u2029c", "mostly ascii then ÿ", "mostly ascii then Ā", "0123456789abcdef\\0123456789abcdef\"", "\b\f\r"];
const keys = ["a", "b", "name", "value", "é", "日本", "with \"q\"", "line\n", "0", "7", "12", "007", "4294967295", "", "toString", "length", "x y", "constructor", "aVeryLongPropertyNameThatIsPastSixteenCharacters", "\ud800k"];
const numbers = [0, -0, 1, -1, 42, 99, 100, 101, 12345, 99999999, 100000000, 2147483647, -2147483648, 4294967296, 9007199254740991, -9007199254740991, 1e21, 1.5, -2.53, 0.1, 1e-7, 123456.789, 1.7976931348623157e308, 5e-324, NaN, Infinity, -Infinity, 1e20, 123456789012345680000, 0.000001, 1.37 * 77, 1 / 3];
class P { x = 1; y: any = 2.5; s = "p"; private z = 3; constructor(n: number) { this.x = n; } }
class Q extends P { t: any[] = []; u: any; constructor(n: number) { super(n); this.u = n % 2 ? undefined : "u"; } get g(): number { return 1; } }
class J { v: any; constructor(v: any) { this.v = v; } toJSON(k: string): any { return { k, v: this.v }; } }
class G { #h = 1; n: any = null; m(): number { return this.#h; } }
const log: string[] = [];
function value(d: number): any {
  const k = rnd(d > 0 ? 34 : 9);
  switch (k) {
    case 0: case 1: return numbers[rnd(numbers.length)]; case 2: return rnd(100000) - 50000; case 3: case 4: return texts[rnd(texts.length)]; case 5: return rnd(2) === 1; case 6: return null; case 7: return undefined; case 8: return (rnd(1000000) - 500000) / 1000;
    case 9: case 10: case 11: { const a: any[] = []; const n = rnd(6); for (let i = 0; i < n; i++) a.push(value(d - 1)); return a; }
    case 12: case 13: case 14: case 15: { const o: any = {}; const n = rnd(7); for (let i = 0; i < n; i++) o[keys[rnd(keys.length)]] = value(d - 1); return o; }
    case 16: { const o: any = { id: rnd(10), name: texts[rnd(texts.length)], list: value(d - 1), sub: { x: value(d - 1), y: 1.25 } }; return o; }
    case 17: { const p: any = new P(rnd(9)); if (rnd(3) === 0) p.extra = value(d - 1); if (rnd(5) === 0) p[3] = "three"; return p; }
    case 18: { const q: any = new Q(rnd(9)); q.t = value(d - 1); if (rnd(4) === 0) delete q.y; return q; }
    case 19: return new J(value(d - 1)); case 20: return new G();
    case 21: { const o: any = { a: 1, b: value(d - 1), c: 3 }; if (rnd(2)) delete o.a; if (rnd(2)) o.a = "again"; return o; }
    case 22: { const o: any = { first: 1, get got() { return value2(); }, last: 2 }; return o; }
    case 23: { const o: any = { p: 1 }; Object.defineProperty(o, "hidden", { value: 1, enumerable: false }); Object.defineProperty(o, "seen", { value: value(d - 1), enumerable: true }); return o; }
    case 24: { const a: any[] = [1, , 3]; a[6] = value(d - 1); return a; } case 25: return new Map([[1, 2]]); case 26: return new Set([1]); case 27: return new Uint8Array([1, 2, rnd(255)]);
    case 28: return new Date(rnd(2000000000) * 1000); case 29: return rnd(2) ? new Number(rnd(9)) : rnd(2) ? new String(texts[rnd(texts.length)]) : new Boolean(rnd(2) === 1);
    case 30: return () => 1; case 31: return Symbol("s");
    case 32: { const o: any = { one: 1, two: null, three: value(d - 1), four: "4" }; const how = rnd(6); o.two = { toJSON(k: string) { log.push(k); if (how === 0) delete o.three; else if (how === 1) o.five = 5; else if (how === 2) { delete o.four; o.four = "new"; } else if (how === 3) o.three = "changed"; else if (how === 4) { o[1] = "index"; } return how === 5 ? undefined : "two" + how; } }; return o; }
    default: { const a: any = [value(d - 1), 2]; a.named = "not written"; if (rnd(2)) a.toJSON = function (k: string) { return ["array", k, this.length]; }; return a; }
  }
}
function value2(): any { return rnd(2) ? { inner: rnd(5) } : rnd(7); }
const rep = (k: string, v: any): any => { log.push(k); return typeof v === "number" ? v + 1 : k === "name" ? undefined : v; };
function repThis(this: any, k: string, v: any): any { if (typeof v === "string") return v.length; if (Array.isArray(this)) log.push(String(this.length)); return v; }
let all = 0; const gaps: any[] = [0, 1, 2, 4, 10, 12, "\t", "--", "é", "日", "0123456789abc", "", 2.9, -1];
for (let i = 0; i < 6000; i++) {
  const v = value(4); let r: string[] = [];
  const tell = (f: () => any): void => { let s: any; try { s = f(); } catch (e) { s = (e as Error).name + ": " + (e as Error).message; } r.push(s === undefined ? "undefined" : s); };
  tell(() => JSON.stringify(v)); tell(() => JSON.stringify(v, null, gaps[rnd(gaps.length)])); 
  if (i % 3 === 0) tell(() => JSON.stringify(v, rep)); if (i % 3 === 1) tell(() => JSON.stringify(v, ["a", "id", "sub", "x", 7, "é", "x"], gaps[rnd(gaps.length)])); if (i % 3 === 2) tell(() => JSON.stringify(v, repThis, 1)); if (i % 5 === 0) tell(() => JSON.stringify([v, { v }, v]));
  const h = r.map(s => s.length + ":" + hash(s)).join(" ") + " " + hash(log.join(",")); log.length = 0; all = (Math.imul(all, 31) + hash(h)) >>> 0;
  if (i % 20 === 0 || i < 60) console.log(i, h, r[0].slice(0, 100).replace(/[^ -~]/g, "?"));
}
console.log(all);
export {};
