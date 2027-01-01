// Objects of JSON.parse with many keys, integer keys, repeated keys, and what a prototype adds to them.
// The tree of JSON.parse, typed reads and large objects
interface C { port: number; name: string; tags: string[]; on: boolean; sub: { n: number; s?: string } }
const good = "{\"port\":1,\"name\":\"ab\",\"tags\":[\"x\",\"yz\"],\"on\":true,\"sub\":{\"n\":2.5}}";
const t = (n: string, f: () => void): void => { try { f(); } catch (e) { console.log(n, String(e)); } };
function f1(s: string): void { const c = JSON.parse(s) as C; console.log(c.port, c.name, c.tags.length, c.on, c.sub.n, c.sub.s, c.name.length, c.tags[1], c.tags[1].length, c.tags[5]); }
function f2(s: string): void { const c: C = JSON.parse(s); let n = 0; for (let i = 0; i < c.tags.length; i++) n += c.tags[i].length; console.log(n, c.port + c.sub.n); }
function f3(s: string): void { const c = JSON.parse(s) as number[]; let n = 0; for (let i = 0; i < c.length; i++) n += c[i]; console.log(n, c.length); }
function f4(s: string): void { const c = JSON.parse(s); let n = ""; for (let i = 0; i < c.name.length; i++) n += c.name[i] + "."; console.log(n, c.name[0] + 1, c.name["length"]); }
function f5(s: string): void { const c = JSON.parse(s) as string; let h = 0; for (let i = 0; i < c.length; i++) h = (h * 31 + c[i].length) | 0; console.log(h, c.length, c[c.length - 1], c[c.length]); }
function f6(s: string, k: any): void { const c = JSON.parse(s); const v = c[k]; console.log(typeof v, String(v)); }
t("f1", () => f1(good)); t("f1", () => f1("{}")); t("f2", () => f2(good)); t("f2", () => f2("{\"tags\":null}")); t("f3", () => f3("[1,2,3.5]")); t("f4", () => f4(good)); t("f4", () => f4("{\"name\":\"日本語😀\"}")); t("f5", () => f5("\"" + "abc日本".repeat(40) + "\"")); t("f5", () => f5("\"x\""));
const keyO = { toString() { console.log("key read"); return "port"; } };
for (const k of ["port", 0, 1, -1, 1.5, NaN, null, undefined, true, keyO, Symbol.iterator, Symbol("q"), 3n, [["port"]], "length"]) for (const s of [good, "[5,6]", "\"xy\"", "7", "null", "{\"null\":1,\"undefined\":2,\"true\":3,\"1.5\":4,\"NaN\":5,\"3\":6}"]) t("f6", () => f6(s, k));
function big(n: number): string { const p: string[] = []; for (let i = 0; i < n; i++) p.push("\"k" + i + "\":" + i); return "{" + p.join(",") + "}"; }
function g1(s: string, n: number): void { const o = JSON.parse(s); let sum = 0; for (let i = 0; i < n; i++) sum += o["k" + i]; console.log(sum, o.k5, o.missing, JSON.stringify(o).length, o["k" + n]); }
g1(big(10), 10); g1(big(23), 23); g1(big(24), 24); g1(big(25), 25); g1(big(63), 63); g1(big(64), 64); g1(big(1000), 1000); g1(big(50000), 50000);
function bigIdx(n: number): string { const p: string[] = []; for (let i = 0; i < n; i++) { p.push("\"" + ((i * 7919) % n) + "\":" + i); if (i % 3 === 0) p.push("\"s" + i + "\":0"); } return "{" + p.join(",") + "}"; }
function g2(s: string): void { const o = JSON.parse(s); const a = o["5"], b = o[6], c = o.s3; console.log(a, b, c, JSON.stringify(o).slice(0, 120), JSON.stringify(o).slice(-60)); }
g2(bigIdx(8)); g2(bigIdx(23)); g2(bigIdx(40)); g2(bigIdx(1000));
function g3(s: string): void { const o = JSON.parse(s); console.log(JSON.stringify(o), o.k3, o.k30); }
{ let s = big(40); g3(s.slice(0, -1) + ",\"k3\":\"again\",\"k30\":{\"x\":1}}"); }
for (let i = 0; i < 3; i++) t("bad", () => g3(big(30).slice(0, -1) + ",\"z\":[1,2,{\"a\":1,}]}"));
function g4(s: string): void { const o = JSON.parse(s); console.log(JSON.stringify(o), JSON.stringify(o).length); }
g4("{\"a\":[1,{\"b\":2}],\"s\":\"x\"}");
(Object.prototype as any).extra = "E"; (Object.prototype as any)[7] = "seven";
function g5(s: string): void { const o = JSON.parse(s); const v = o.extra, w = o[7]; console.log(v, w); }
g5("{}"); g5("{\"extra\":1}"); g5("5"); g5("\"s\"");
(Object.prototype as any).toJSON = function (this: any) { return Array.isArray(this) ? "ARR" : "OBJ"; };
g4("{\"a\":1}"); g4("[1]"); g4("5");
delete (Object.prototype as any).toJSON; g4("{\"a\":1}"); delete (Object.prototype as any).extra; g5("{}");
async function h1(s: string): Promise<void> { const o = JSON.parse(s); await null; console.log(o.a, JSON.stringify(o)); await null; const v = o.b; console.log(typeof v); }
function* h2(s: string): Generator<number> { const o = JSON.parse(s); yield 1; console.log(o.a); yield 2; console.log(JSON.stringify(o)); }
h1("{\"a\":[1,2],\"b\":{}}").then(() => { for (const x of h2("{\"a\":\"q\"}")) console.log(x); });
export {};
