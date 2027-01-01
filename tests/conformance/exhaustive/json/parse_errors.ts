// What JSON.parse says of a text that is no JSON, and where.
// What JSON.parse says of a text that is no JSON
function main(): void {
  const t = (s: any): void => { try { console.log(JSON.stringify(s), JSON.stringify(JSON.parse(s))); } catch (e) { console.log(JSON.stringify(s), String(e)); } };
  const texts: any[] = ["", " ", "ab", "{", "{a", "{\"a\"", "{\"a\":", "{\"a\":1", "{\"a\":1,", "{\"a\":1,}", "{\"a\" 1}", "{\"a\":1 2}", "[", "[1", "[1,", "[1,]", "[1 2]", "[,1]",
    "tru", "trux", "true1", "nul", "nulL", "fals3", "t\"ue", "-", "-a", "-1-", "01", "1.", "1.x", "1e", "1e+", "1e+x", "1.5e3x", ".5", "+1", "\"", "\"ab", "\"a\nb\"", "\"\\x\"", "\"\\", "\"\\u12\"", "\"\\u12g4\"", "\"\\u\"",
    "undefined", "NaN", "Infinity", "-Infinity", "[object Object]", undefined, NaN, {}, [1, 2], "{\"a\":[1,{\"b\":2,}]}", "1 1", "1\n\n  x", "{\n  \"a\": 1,\n  \"b\": x\n}", "{\r\n \"a\": 1\r\n \"b\"}", "{'a': 1}",
    "this is a long text and it is no JSON", "[1, 2, 3, 4, 5, 6, 7, oops, 8, 9, 10]", "[1, 2, 3, 4, 5, 6, 7, 8, 9, oops]", "[\"日本語\", 語]", "\"\u0001\"", "]", "}", ":", ",", "[1}", "{\"a\":1]", "{\"a\":\"b\"c}", "<!DOCTYPE html><html></html>", "nullnull", "[\"a\" \"b\"]", "{\"a\":1 \"b\"}", "[-]", "[1.2.3]", "[0x10]", "{1:2}", "😀", "[😀😀😀😀😀😀😀😀😀😀😀]", "/* c */ 1", "\v1", "\u00a01"];
  for (const s of texts) t(s);
  const good = "{\"a\": [1, -2.5e3, true, false, null, \"x\\u0041\\n\"], \"b\": {\"c\": {}, \"d\": []}}";
  for (let i = 0; i < good.length; i++) { t(good.slice(0, i)); t(good.slice(0, i) + good.slice(i + 1)); t(good.slice(0, i) + "x" + good.slice(i)); t(good.slice(0, i) + "\"" + good.slice(i)); t(good.slice(0, i) + "7" + good.slice(i)); t(good.slice(0, i) + "," + good.slice(i)); t(good.slice(0, i) + "\n" + good.slice(i)); }
}
main();
export {};
