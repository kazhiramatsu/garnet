// A Symbol does not become a string: `+=`, a template, join (an element, the separator) throw; String(s) and [s].toLocaleString() do not.
const s: any = Symbol("q"); const w: any = { s, o: { toString() { return "O"; } }, p: { [Symbol.toPrimitive](h: string) { return h; } } };
const t = (f: () => any) => { try { console.log(f()); } catch (e) { console.log((e as Error).constructor.name, (e as Error).message); } };
t(() => { let a = ""; for (let i = 0; i < 2; i++) { a += w.s; } return a; });
t(() => { let a = ""; for (let i = 0; i < 2; i++) { a += w.p; } return a; });
t(() => { let a = ""; for (let i = 0; i < 2; i++) { a += w.o; } return a; });
t(() => "x" + w.s); t(() => w.s + "x"); t(() => `${w.s}`); t(() => `a${w.p}b${w.o}`); t(() => "x" + w.p + w.o); t(() => w.s + 1); t(() => 1 + w.s); t(() => +w.s);
t(() => ["a", w.s].join()); t(() => "x".concat(w.s)); t(() => String(w.s)); t(() => w.s + w.s); t(() => w.p + 1); t(() => [w.p, 1].join("-")); t(() => w.s - 1);
t(() => { let a: any = "k"; for (const c of ["a", w.s]) a = a + c; return a; }); t(() => "a" < w.s); t(() => w.s * 2); t(() => { let n = 0; for (let i = 0; i < 2; i++) n += w.s; return n; });
t(() => String(["a", w.s])); t(() => `${[w.s]}`); t(() => [[w.s]].toString()); t(() => [w.s, 1].join("-")); t(() => ["x"].join(w.s)); t(() => "" + [w.s]); t(() => [1, [2, [w.s]]].join()); t(() => [w.s].toLocaleString());
