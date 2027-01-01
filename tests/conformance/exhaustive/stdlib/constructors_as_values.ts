// The library's constructors called as values, with and without new.
const t = (n: string, f: () => unknown): void => { try { const r = f(); console.log(n, typeof r, String(r)); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const E: any[] = [Error, TypeError, RangeError, SyntaxError, ReferenceError, EvalError, URIError];
for (const e of E) { const n = e.name; t(n, () => { const x = e("m"); return [x instanceof e, x instanceof Error, x.name, x.message, Object.keys(x).length, Object.prototype.toString.call(x), typeof x.stack, x.constructor === e].join(); }); t(n + " none", () => { const x = e(); return [x instanceof e, x.message === "", "message" in x, Object.hasOwn(x, "message")].join(); }); t(n + " undefined", () => Object.hasOwn(e(undefined), "message")); t(n + " cause", () => e("m", { cause: 5 }).cause); t(n + " new", () => { const x = new e("q", { cause: 1 }); return [x instanceof e, x.cause, x.message].join(); }); t(n + " map", () => ["a"].map(e as any).join()); t(n + " call", () => e.call(null, "z").message); }
t("aggregate", () => { const A: any = AggregateError; const x = A([1, 2], "m"); return [x instanceof AggregateError, x.errors.length, x.message].join(); });
const C: any[] = [Map, Set, WeakMap, WeakSet, Promise, Date, Array, Object, String, Number, Boolean, RegExp, Symbol, BigInt, ArrayBuffer, Uint8Array, DataView, Proxy, WeakRef];
for (const c of C) { const n = c.name; t(n + " call none", () => Object.prototype.toString.call(c())); t(n + " call one", () => { const r = c(1); return typeof r === "object" ? Object.prototype.toString.call(r) : n === "Date" ? "text" : String(r); }); t(n + " new none", () => Object.prototype.toString.call(new c())); t(n + " length", () => [c.length, c.name, typeof c.prototype].join()); }
t("String symbol", () => { const S: any = String; return S(Symbol("x")); });
t("String object", () => { const S: any = String; return S({ toString: () => "o" }); });
t("String new symbol", () => { const S: any = String; return new S(Symbol("x")).length; });
t("Boolean", () => { const B: any = Boolean; return [B(""), B("x"), B(0n), new B(false) ? 1 : 2].join(); });
t("Object", () => { const O: any = Object; return [typeof O(1), O(null) !== null, O("ab").length].join(); });
t("Array", () => { const A: any = Array; return [A(3).length, A("3").length, A(1, 2).length].join(); });
t("Array bad", () => { const A: any = Array; return A(-1).length; });
t("BigInt", () => { const B: any = BigInt; return [B("12"), B(5), B(true)].join(); });
t("BigInt bad", () => { const B: any = BigInt; return B(1.5); });
t("Symbol", () => { const S: any = Symbol; return [S("d").toString(), S().toString(), S(undefined).description === undefined].join(); });
t("Symbol new", () => { const S: any = Symbol; return new S(); });
t("filter Boolean", () => [0, 1, "", "a", null].filter(Boolean).join());
t("map String", () => [1, null, undefined, true].map(String).join("|"));
t("map Number", () => ["1", "x", null].map(Number).join("|"));
t("map Symbol", () => ["a"].map((x) => Symbol(x)).map(String).join());
t("map Object", () => [1, "a"].map(Object).map((x) => typeof x).join());
t("map Array", () => [1, 2].map(Array as any).map((x: any) => x.length).join());
t("map Date", () => typeof [1].map(Date as any)[0]);
t("JSON", () => [["{\"a\":1}"].map((x) => JSON.parse(x)).length, [{ a: 1 }].map(JSON.stringify as any).join()].join());
t("encode", () => [["a b"].map(encodeURIComponent).join(), ["a%20b"].map(decodeURIComponent).join(), ["a b?"].map(encodeURI).join(), ["%3F"].map(decodeURI).join(), (encodeURIComponent as any)(), (escape as any)("é"), (unescape as any)("%E9")].join());
export {};
