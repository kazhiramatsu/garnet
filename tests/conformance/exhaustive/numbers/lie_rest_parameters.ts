// A text where a rest parameter says number: what its elements are added to, copied to and compared with.
const w: any = { n: "7", m: null };
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name); } };
function twice(...a: number[]): unknown { const v = a[0]; return v + v; }
function one(...a: number[]): unknown { return a[0] + 1; }
function both(...a: number[]): unknown { return a[0] + a[a.length - 1]; }
function held(...a: number[]): unknown { const s: any = a[0]; return s + s; }
function walked(...a: number[]): unknown { let r: unknown = 0; for (const v of a) r = [r, v, v + v]; return r; }
function kept(...a: number[]): unknown { const v = a[0]; return [v, v + v, typeof v, a.length]; }
function later(k: number, ...a: number[]): unknown { return [k, a[0] + k, typeof a[0]]; }
function passed(...a: number[]): unknown { return kept(...a); }
function mapped(...a: number[]): unknown { return a.map(x => x + 1); }
for (const v of [w.n, w.m, w.none, 7]) {
  t("twice", () => twice(v)); t("one", () => one(v)); t("both", () => both(1, v)); t("held", () => held(v)); t("walked", () => walked(2, v));
  t("kept", () => kept(v)); t("later", () => later(1, v)); t("passed", () => passed(v)); t("mapped", () => mapped(1, v));
}
t("direct", () => [twice(w.n), one(w.n), held(w.n), kept(w.n)]);
export {};
