// An iterator whose next gives something that is no object, or that has no next: a TypeError, for a Symbol and a BigInt too.
// What a step gives that is no result object.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, `${(e as Error).name}: ${(e as Error).message}`); } };
const giving = (r: unknown): any => ({ [Symbol.iterator]: () => ({ next: () => r, return: () => r }) });
for (const r of [5, "abc", true, null, undefined, Symbol("q"), 3n]) {
  const n = String(r);
  t(`${n} for of`, () => { for (const x of giving(r)) return x; return 0; });
  t(`${n} spread`, () => [...giving(r)]);
  t(`${n} pattern`, () => { const [a] = giving(r); return a; });
  t(`${n} from`, () => Array.from(giving(r)));
  t(`${n} map`, () => new Map(giving(r)));
  t(`${n} typed`, () => { for (const x of giving(r) as Iterable<number>) return x; return 0; });
  t(`${n} delegated`, () => { function* g(): Generator<unknown> { yield* giving(r); } return [...g()]; });
}
export {};
