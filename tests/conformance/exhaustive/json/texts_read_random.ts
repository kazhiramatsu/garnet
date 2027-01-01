// JSON.parse of texts made at random, two in five of them broken: the value with the order of its keys, or the message; and
// what a reviver is called with (the source text in its third argument) while it deletes, adds, replaces and freezes.
let seed = 20270101;
const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const pick = <T>(a: T[]): T => a[rnd(a.length)];
const WS = ["", "", "", "", " ", "\n", "\t", "\r\n  ", "  "];
const NAMES = ["a", "b", "id", "name", "a", "1", "0", "42", "__proto__", "toJSON", "constructor", "length", "é", "日本", "\\u0061", "x\\ny", "long name of a property", "01", "-1", "4294967295", "", " ", "value", "\\ud83d\\ude00", "\\ud800"];
const STR = ["", "a", "abcde", "abcdef", "0123456789abcdef0123456789", "é", "ÿ!", "日本語のテキスト", "a\\\"b", "\\\\", "\\/", "\\n\\r\\t\\b\\f", "\\u00e9", "\\u0000", "\\ud83d\\ude00", "😀", "\\ud800", "x\\udc00y", "\u2028", "\u007f", "0123456\\u0041", "01234567\\n89", "ab cd ef gh ij kl mn op"];
const num = (): string => {
  switch (rnd(14)) {
    case 0: return "0"; case 1: return "-0"; case 2: return String(rnd(100)); case 3: return String(-rnd(1000000000));
    case 4: return String(rnd(1 << 24) * 4096 + rnd(4096)) + String(rnd(1 << 24)); case 5: return rnd(1000) + "." + rnd(100000);
    case 6: return "0." + "0".repeat(rnd(12)) + rnd(1 << 24); case 7: return rnd(10) + "." + rnd(1 << 24) + rnd(1 << 24) + "e" + (rnd(640) - 330);
    case 8: return rnd(10) + "E+" + rnd(310); case 9: return "-" + (rnd(9) + 1) + "e-" + rnd(330); case 10: return String(rnd(1 << 24) / 1000);
    case 11: return String((rnd(1 << 24) + 0.5) * Math.pow(2, rnd(60) - 30)); case 12: return "9007199254740993"; default: return "1".repeat(1 + rnd(30)) + (rnd(2) ? "." + "7".repeat(1 + rnd(30)) : "");
  }
};
const text = (depth: number): string => {
  const w = (): string => pick(WS);
  const k = rnd(depth > 0 ? 12 : 7);
  if (k < 3) return num();
  if (k < 5) return '"' + pick(STR) + (rnd(3) ? "" : pick(STR)) + '"';
  if (k === 5) return pick(["true", "false", "null"]);
  if (k === 6) return pick(["[]", "{}", "[ ]", "{\n}"]);
  const n = 1 + (rnd(12) ? rnd(5) : rnd(50));
  const parts: string[] = [];
  if (k < 9) { const same = rnd(3) ? 0 : 1; for (let i = 0; i < n; i++) parts.push(w() + (same ? num() : text(depth - 1)) + w()); return "[" + parts.join(",") + "]"; }
  for (let i = 0; i < n; i++) parts.push(w() + '"' + (rnd(4) ? pick(NAMES) : "k" + i) + '"' + w() + ":" + w() + text(depth - 1) + w());
  return "{" + parts.join(",") + "}";
};
const broken = (t: string): string => {
  const at = rnd(t.length + 1);
  switch (rnd(6)) {
    case 0: return t.slice(0, at);
    case 1: return t.slice(0, at) + t.slice(at + 1);
    case 2: return t.slice(0, at) + pick(["\"", "\\", "{", "}", "[", "]", ",", ":", "0", "-", ".", "e", "\n", "\u0001", "é", "日", "'", "/", "x", "\u00a0", "+"]) + t.slice(at);
    case 3: return t + pick([" ", "x", ",", "]", "}", "1", "\"", "\u0000"]);
    case 4: return t.slice(0, at) + pick(["tru", "nul", "fals", "truex", "NaN", "Infinity", "undefined", "01", "1.", ".5", "-", "1e", "1e+", "\\x41", "\\u12", "\\u12G4"]) + t.slice(at + rnd(4));
    default: return t.slice(0, at) + t.slice(Math.min(t.length, at + 1 + rnd(8)));
  }
};
const show = (v: any, d: number = 0): string => {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
  if (v === null || typeof v !== "object") return String(v);
  if (d > 30) return "deep"; if (v === Object.prototype) return "OP";
  if (Array.isArray(v)) { const p: string[] = []; for (let i = 0; i < v.length; i++) p.push(i in v ? show(v[i], d + 1) : "hole"); return "[" + p.join() + "]"; }
  return (Object.getPrototypeOf(v) === Object.prototype ? "" : "odd") + "{" + Reflect.ownKeys(v).map((k) => String(k).length + JSON.stringify(k) + show(Object.getOwnPropertyDescriptor(v, k)!.value, d + 1)).join() + "}";
};
let log = "";
const revive = function (this: any, key: string, value: any, context: any): any {
  log += (Array.isArray(this) ? "A" : "O") + key + ":" + typeof value + (context !== undefined && "source" in context ? "=" + context.source : "") + ";";
  switch (rnd(40)) {
    case 0: return undefined;
    case 1: return [value, 1];
    case 2: return { was: value };
    case 3: if (typeof this === "object" && !Array.isArray(this)) this.added = { q: 5, r: [1, 2] }; return value;
    case 4: if (Array.isArray(this)) this.push(7); return value;
    case 5: if (Array.isArray(this)) this.length = this.length >> 1; return value;
    case 6: for (const k of Object.keys(this)) if (k !== key) { delete this[k]; break; } return value;
    case 7: for (const k of Object.keys(this)) if (k !== key) { this[k] = typeof this[k] === "number" ? this[k] : 12; break; } return value;
    case 8: for (const k of Object.keys(this)) if (k !== key) { this[k] = [3, { z: "z" }]; break; } return value;
    case 9: Object.freeze(this); return value;
    case 10: if (!Array.isArray(this) && key !== "zz") Object.defineProperty(this, "zz", { get() { return 4; }, enumerable: true, configurable: true }); return value;
    case 11: return typeof value === "number" ? value + 1 : value;
    default: return value;
  }
};
const one = (t: string, r: boolean): string => {
  log = "";
  try { return r ? show((JSON.parse as any)(t, revive)) + log : show(JSON.parse(t)); } catch (e) { const x = e as Error; return x.name + ": " + x.message + log; }
};
const sum = (h: number, s: string): number => { for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
for (let b = 0; b < 400; b++) {
  let h = 2166136261;
  for (let i = 0; i < 50; i++) {
    let t = text(rnd(6)); const r = rnd(4) === 0; if (rnd(5) < 2) { t = broken(t); if (rnd(4) === 0) t = broken(t); }
    const s = one(pick(WS) + t + pick(WS), r);
    h = sum(h, s);
  }
  console.log(b, h);
}
export {};
