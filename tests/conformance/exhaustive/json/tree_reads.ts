// A value of JSON.parse that stays in its function: every read of it is the read of an object, an array or a text.
// JSON.parse whose value stays in the function (a parsed tree read in place)
const texts = ["{\"b\":1,\"1\":2,\"0\":3,\"a\":{\"z\":1,\"10\":2,\"9\":3}}", "{\"0\":\"zero\",\"length\":7}", "\"text\"", "\"日本\"", "null", "5", "true", "[1,2.53,-0,1e999,1e-7,1e21,123456789012345680000]", "\"\\ud800x\"", "[\"\\udc00\\ud800\"]",
  "{\"a\":1,\"a\":2}", "{\"__proto__\":{\"x\":1}}", "{\"a\":[10,20,{\"b\":\"c\"}]}", "[]", "{}", "{\"\":1}", "[[1,[2,[3]]]]", "{\"a\":null}", "{\"a\":\"5\"}", "{\"toString\":1}", "{\"x\":\"\\u0041\\n\\\"\\u2028\"}", "1e400", "-1e400", "{\"k\":-0}", "0.1", "{\"4294967295\":1,\"4294967294\":2,\"01\":3,\"-1\":4}"];
const show = (f: () => any): string => { try { const v = f(); return typeof v + " " + (typeof v === "function" ? "f" : typeof v === "object" ? "obj" : String(v)); } catch (e) { return String(e); } };
function s1(t: string): void { const o = JSON.parse(t); console.log("stringify", JSON.stringify(o)); }
function s2(t: string): void { const o = JSON.parse(t); console.log("indent", JSON.stringify(o, null, 1)); }
function s3(t: string): void { const o = JSON.parse(t); console.log("len", JSON.stringify(o).length); }
function p1(t: string): void { try { const o = JSON.parse(t); const v = o.a; console.log("a", typeof v, JSON.stringify(v)); } catch (e) { console.log(String(e)); } }
function p2(t: string): void { try { const o = JSON.parse(t); const v = o[0]; console.log("0", typeof v, JSON.stringify(v)); } catch (e) { console.log(String(e)); } }
function p3(t: string, k: string): void { try { const o = JSON.parse(t); const v = o[k]; console.log(k, typeof v); } catch (e) { console.log(String(e)); } }
function p4(t: string): void { try { const o = JSON.parse(t); const v = o.a.b; console.log("a.b", typeof v); } catch (e) { console.log(String(e)); } }
function p5(t: string): void { try { const o = JSON.parse(t); const v = o.length; console.log("length", typeof v, String(v)); } catch (e) { console.log(String(e)); } }
function p6(t: string): void { try { const o = JSON.parse(t); const v = o.toString; console.log("toString", typeof v); } catch (e) { console.log(String(e)); } }
function p7(t: string): void { try { const o = JSON.parse(t); const v = o.constructor; console.log("constructor", typeof v); } catch (e) { console.log(String(e)); } }
function p8(t: string): void { try { const o = JSON.parse(t); console.log("+", o + 1, 1 + o); } catch (e) { console.log(String(e)); } }
function p9(t: string): void { try { const o = JSON.parse(t); console.log("ops", o * 2, o - 1, -o, !o, typeof o); } catch (e) { console.log(String(e)); } }
function p10(t: string): void { try { const o = JSON.parse(t); let n = 0; for (let i = 0; i < o.length; i++) n += typeof o[i] === "number" ? o[i] : 1; console.log("sum", n); } catch (e) { console.log(String(e)); } }
function p11(t: string): void { try { const o = JSON.parse(t); const v = o.a[1]; console.log("a[1]", typeof v, String(v)); } catch (e) { console.log(String(e)); } }
function p12(t: string): void { try { const o = JSON.parse(t); const v = o.__proto__; console.log("__proto__", typeof v, v === Object.prototype); } catch (e) { console.log(String(e)); } }
function p13(t: string): void { try { const o = JSON.parse(t); if (o) console.log("truthy"); else console.log("falsy"); } catch (e) { console.log(String(e)); } }
function p14(t: string): void { try { const o = JSON.parse(t); console.log("cmp", o < 3, o > 1, o <= "text"); } catch (e) { console.log(String(e)); } }
function p15(t: string): void { try { const o = JSON.parse(t); console.log("in", "a" in o, "toString" in o); } catch (e) { console.log(String(e)); } }
function p16(t: string): void { try { const o = JSON.parse(t); console.log("tpl", `${o}`); } catch (e) { console.log(String(e)); } }
function p17(t: string): void { try { const o = JSON.parse(t); const a = o.a; const b = a.length; console.log("a.length", typeof b, String(b)); } catch (e) { console.log(String(e)); } }
function p18(t: string): void { try { const o = JSON.parse(t); const v = o["0"]; console.log("'0'", typeof v, String(v)); } catch (e) { console.log(String(e)); } }
function p19(t: string): void { try { const o = JSON.parse(t); const v = o[1.5]; const w = o[-1]; console.log("1.5", typeof v, typeof w); } catch (e) { console.log(String(e)); } }
function p20(t: string): void { try { const o = JSON.parse(t); const v = o?.a?.b; console.log("?.", typeof v); } catch (e) { console.log(String(e)); } }
function p21(t: string): void { try { const { a, ...r } = JSON.parse(t); console.log("rest", JSON.stringify(a), JSON.stringify(r)); } catch (e) { console.log((e as Error).name); } }
function p22(t: string): void { try { const o = JSON.parse(t); const k: any = o; const v = k[1]; console.log("[1]", typeof v, String(v)); } catch (e) { console.log(String(e)); } }
for (const t of texts) {
  console.log("==", t);
  s1(t); s2(t); s3(t); p1(t); p2(t); for (const k of ["a", "0", "length", "toString", "01", "-1", "__proto__", "constructor", ""]) p3(t, k);
  p4(t); p5(t); p6(t); p7(t); p8(t); p9(t); p10(t); p11(t); p12(t); p13(t); p14(t); p15(t); p16(t); p17(t); p18(t); p19(t); p20(t); p21(t); p22(t);
}
export {};
