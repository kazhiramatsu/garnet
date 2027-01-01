// What the library and a pattern say of a value that is not iterable.
// (an error that V8 names by its place in the source, `a is not iterable`, says what the value is here)
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, `${(e as Error).name}: ${(e as Error).message.replace(/^.*? is not iterable$/, "it is not iterable")}`); } };
const vs: Record<string, any> = { num: 5, nan: NaN, frac: 1.5, bool: true, sym: Symbol("q"), big: 3n, nul: null, und: undefined, fn: function foo() {}, obj: {}, date: new Date(0), arrow: () => 1 };
const o: { v: any } = { v: 0 };
for (const k of Object.keys(vs)) {
  o.v = vs[k];
  t(`${k} pattern`, () => { const [x] = o.v; return x; });
  t(`${k} typed pattern`, () => { const [x] = o.v as number[]; return x; });
  t(`${k} map`, () => new Map(o.v).size);
  t(`${k} set`, () => new Set(o.v).size);
  if (o.v != null) t(`${k} entries`, () => Object.keys(Object.fromEntries(o.v)).length);
}
const all = async (): Promise<void> => { for (const k of Object.keys(vs)) for (const f of [Promise.all, Promise.race]) try { await (f as any).call(Promise, vs[k]); } catch (e) { console.log(k, (e as Error).message); } };
await all();
export {};
