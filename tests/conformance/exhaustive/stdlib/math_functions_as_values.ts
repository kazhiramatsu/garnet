// Math's functions, parseInt, Number and their like called as values, with arguments that are no numbers.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const xs: any[] = ["3", 2, null, true];
for (const f of [Math.max, Math.min, Math.hypot, Math.abs, Math.floor, Math.ceil, Math.round, Math.trunc, Math.sign, Math.sqrt, Math.cbrt, Math.log2, Math.fround, Math.clz32, Math.exp] as ((...a: any[]) => number)[]) {
  const name = f.name;
  t(name + " text", () => f("3")); t(name + " null", () => f(null)); t(name + " true", () => f(true)); t(name + " undefined", () => f(undefined)); t(name + " none", () => f()); t(name + " object", () => f({ valueOf: () => 4 }));
  t(name + " two", () => f("3", 2)); t(name + " array", () => f([5])); t(name + " big", () => f(1n)); t(name + " map", () => xs.map(f as any).join()); t(name + " apply", () => f.apply(null, xs)); t(name + " call", () => f.call(null, "1.5", "7")); t(name + " bind", () => f.bind(null, "9")("10"));
}
for (const f of [Math.atan2, Math.pow, Math.imul] as ((...a: any[]) => number)[]) { t(f.name, () => f("3", "2")); t(f.name + " one", () => f("3")); t(f.name + " object", () => f({ valueOf: () => 4 }, null)); }
for (const f of [parseInt, parseFloat, Number, isNaN, isFinite, Number.isInteger, Number.isNaN, Number.parseFloat] as ((...a: any[]) => any)[]) { t(f.name, () => f("12", "8")); t(f.name + " undefined", () => f(undefined)); t(f.name + " none", () => f()); t(f.name + " null", () => f(null)); t(f.name + " object", () => f({ toString: () => "0x1f" })); t(f.name + " map", () => ["10", "10", "10"].map(f as any).join()); }
const s: any = "hello", a: any = [3, 1, 2], d: any = new Date(0);
t("charAt", () => [s.charAt("1"), s.charAt(), s.charAt(null), s.charAt(undefined), s.charAt(1.7)]);
t("charCodeAt", () => [s.charCodeAt("1"), s.charCodeAt(), s.charCodeAt(9)]);
t("slice", () => [s.slice("1"), s.slice(null, "3"), s.slice(undefined, undefined), s.substring("3", "1"), s.substr("1", "2")]);
t("repeat", () => [s.repeat("2"), s.repeat(), s.padStart("7", 1), s.padEnd("7", null), s.at("-1"), s.at()]);
t("array", () => [a.slice("1"), a.at("1"), a.indexOf("1"), a.indexOf(1, "1"), a.lastIndexOf(1, "0"), a.includes(1, "2"), a.fill(0, "1", "2"), a.splice("1", "1"), a.flat("1"), a.with("0", 5)]);
t("toFixed", () => [(1.5 as any).toFixed("2"), (1.5 as any).toFixed(undefined), (255 as any).toString("16"), (1.5 as any).toPrecision("3"), (1.5 as any).toExponential("3")]);
t("date", () => [d.setTime("5"), d.setUTCHours("3"), d.setUTCDate(), d.getTime()]);
t("date parts", () => [new (Date as any)("5").getTime() > 0, new (Date as any)(null).getTime(), new (Date as any)(undefined).getTime(), new (Date as any)(true).getTime(), (Date as any).UTC("2020"), (Date as any).UTC(), (Date as any).UTC(2020, undefined)]);
t("fromCharCode", () => [(String as any).fromCharCode("65", null, 66.9), (String as any).fromCodePoint("65")]);
t("typed", () => { const f = new Float64Array(4) as any; f[0] = "3"; f[1] = null; f[2] = undefined; f.fill("7", "3"); return [...f, f.indexOf(3), f.subarray("1", "2").length]; });
t("typed int", () => { const f = new Uint8Array(4) as any; f[0] = "3"; f[1] = null; f[2] = undefined; f[3] = { valueOf: () => 258 }; return [...f]; });
t("typed set", () => { const f = new Float32Array(3) as any; f.set(["1", null, undefined]); return [...f]; });
t("typed of", () => [[...(Float64Array as any).of("1", null, undefined)], [...(Float64Array as any).from(["1", null, undefined])], new (Float64Array as any)("3").length, new (Float64Array as any)(null).length]);
t("atomics", () => { const i = new Int32Array(2); return [(Atomics as any).add(i, "0", "5"), (Atomics as any).store(i, 1, "7"), i[0], i[1]]; });
t("dataview", () => { const v = new DataView(new ArrayBuffer(16)) as any; v.setFloat64("0", "1.5"); v.setInt8(8, "300"); v.setUint16("10", null); return [v.getFloat64("0"), v.getInt8("8"), v.getUint16(10), v.getFloat64()]; });
t("json space", () => [JSON.stringify({ a: 1 }, null, "2" as any), JSON.stringify({ a: 1 }, null, new Number(1) as any)]);
t("array length", () => { const x: any = []; x.length = "3"; return [x.length, new (Array as any)("3").length]; });
t("bigint", () => [(BigInt as any).asIntN("8", 300n), (1n as any).toString("2")]);
t("random", () => typeof (Math.random as any)("x"));
export {};
