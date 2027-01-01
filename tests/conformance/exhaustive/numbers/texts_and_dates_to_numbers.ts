// Numbers out of texts, dates and library values: what gives a NaN and what does not.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
t("round", () => { const d = new Date(1577934245000); return [Date.parse(d.toString()) === d.getTime(), Date.parse(d.toUTCString()) === d.getTime(), Date.parse(d.toISOString()) === d.getTime(), Date.parse(d.toLocaleString()) === d.getTime(), Date.parse(d.toDateString())]; });
t("Number", () => ["", " ", "1_000", "0x1F", "0b101", "0o17", "1e3", ".5", "5.", "+5", "-5", "--5", "Infinity", "-Infinity", "infinity", "1n", "\n12\t", "1 2", "0x", "1e", "١", "１"].map(Number).join());
t("unary", () => [+"", +" 7 ", +[], +[5], +[1, 2], +{} as any, +null!, +(undefined as any), +true, +new Date(5), +(() => 1) as any].join());
t("Number()", () => [Number(), Number(undefined), Number(null), Number([]), Number(["8"]), Number({}), Number(10n), Number(new Date(7)), Number(Symbol.iterator.toString())].join());
t("Number value", () => { const f = Number; const g: any = Number; return [f(), g(), [1].map(() => g()).join(), g.call(null), g.apply(null, []), g.apply(null, [undefined]), g.bind(null)(), new g().valueOf(), new Number().valueOf()].join(); });
t("String value", () => { const g: any = String; return [JSON.stringify(g()), g(undefined), JSON.stringify(g.call(null)), JSON.stringify(new g().valueOf())].join(); });
t("Boolean value", () => { const g: any = Boolean; return [g(), g(undefined), g.call(null, 1)].join(); });
t("parse", () => ["12px", "px", "", "0x1f", "1e3", "-0", "  42", "3.14abc", ".5", "-.5e-2x", "Infinityx", "+"].map((s) => `${parseInt(s)}/${parseFloat(s)}`).join());
t("radix", () => [parseInt("11", 2), parseInt("zz", 36), parseInt("10", 1), parseInt("10", 37), parseInt("0x10", 16), parseInt("10", NaN), parseInt("9", 8), parseInt("123", 4)].join());
t("Math", () => [Math.max(), Math.min(), Math.max(NaN, 1), Math.hypot(), Math.hypot(NaN, Infinity), Math.pow(NaN, 0), Math.pow(1, Infinity), Math.sign(-0), Math.round(-0.4), Math.atan2(0, -0), (-8) ** (1 / 3), 0 / 0, Infinity - Infinity, 0 * Infinity, 5 % 0, Infinity % 5, 5 % Infinity, -5 % 5, Math.sqrt(-1), Math.log(-1), Math.acos(2), Math.fround(1e40), Math.clz32(NaN)].map((x) => Object.is(x, -0) ? "-0" : String(x)).join());
t("reduce", () => [[].reduce((a: number, b: number) => a + b, 0), ([] as number[]).length / 0].join());
t("sort", () => [3, undefined, 1, NaN, 2].sort().join());
t("sort by", () => [3, 1, 2].sort((() => undefined) as any).join());
t("dates", () => [new Date(NaN).getTime(), new Date("x").getFullYear(), new Date(2020, 0).getMonth(), new Date(2020, NaN).getTime(), new Date(8.64e15 + 1).getTime(), new Date(undefined as any).getTime(), new Date(null as any).getTime(), new Date("").getTime(), +new Date(2020, 1, 30), new Date(0).setHours(NaN), new Date(99, 0).getFullYear(), new Date(-1, 0).getFullYear()].join());
t("Intl", () => [NaN.toLocaleString(), (0 / 0).toFixed(2), NaN.toString(16), `${NaN}`, JSON.stringify([NaN, Infinity]), isNaN("x" as any), isNaN("" as any), isFinite("5" as any)].join());
export {};
