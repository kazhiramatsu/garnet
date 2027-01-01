// the truth of a value is asked of the value: an `any` gives a boolean's place a 1, a "false", an object
const w: any = JSON.parse('{"n":3,"s":"str","e":"","z":null,"o":{"length":"7"},"a":[1],"t":true,"y":"false","zero":0}'); w.f = (a: number, b: number) => a;
function t(k: string, f: () => unknown): void { try { console.log(k, f()); } catch (e) { console.log(k, (e as Error).constructor.name); } }
for (const k of ["n", "s", "e", "z", "o", "a", "t", "y", "zero", "f", "u"]) {
  const b: boolean = w[k]; t(k + " if", () => b ? 1 : 2); t(k + " not", () => !b); t(k + " and", () => b && 5); t(k + " or", () => b || 6); t(k + " eq", () => b === true); t(k + " str", () => `${typeof b}`); t(k + " ne", () => b !== false);
  const go = (x: boolean): number => { if (x) return 1; if (!x) return 2; return 3; }; t(k + " arg", () => go(w[k]));
}
class C { on: boolean = false; } const c = new C(); for (const k of ["n", "s", "e", "z", "u", "y"]) { (c as any).on = w[k]; t(k + " field", () => c.on ? 1 : 2); t(k + " field val", () => c.on); while (c.on) { t(k, () => "loop"); break; } }
const bs: boolean[] = [true]; (bs as any[]).push("x", 0, null, 5); for (const b of bs) t("elem", () => b ? 1 : 2); t("filter", () => bs.filter((b) => b).length); t("every", () => bs.every((b) => b)); t("some", () => bs.some((b) => !b));
for (const k of ["n", "zero", "t", "e", "y"]) { const s: string = w[k]; t(k + " string", () => s ? 1 : 2); const o: { a: number } = w[k]; t(k + " object", () => o ? 1 : 2); t(k + " !object", () => !o); t(k + " !!", () => !!s && !!o); }
interface HasX { x: number }
for (const big of [0n, 1n] as any[]) { const b: boolean = big, s: string = big, o: HasX = big, u: HasX | undefined = big; t("bigint", () => [b ? 1 : 2, s ? 1 : 2, o ? 1 : 2, !o, u ? 1 : 2, u && 3, o || 4].join()); }
export {};
