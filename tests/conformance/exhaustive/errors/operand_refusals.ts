// What `in` and `instanceof` say of an operand that is no object.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
const sym = Symbol("s");
for (const v of [null, undefined, 5, "abc", true, sym, 10n, { a: 1 }, [1], (() => 1)] as any[]) {
  t("in", () => "a" in v); t("in computed", () => ("a" + 1) in v); t("in number", () => 3 in v); t("in symbol", () => sym in v); t("instanceof", () => ({}) instanceof v);
}
const m = undefined as unknown as Map<string, number>, s = null as unknown as Set<number>, x = undefined as unknown as string; t("map size", () => m.size); t("set size", () => s.size); t("length", () => x.length);
export {};
