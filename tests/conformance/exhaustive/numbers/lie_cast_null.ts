// `e as number` of null and undefined: no index, equal to no number, 0 to an operator; a text put into an array or a Set by a method.
const show = (x: unknown): string => `${typeof x} ${String(x)}`;
const box = (x: unknown): any => ({ x });
function asked(n: unknown): void {
  try { throw n; } catch (e) {
    const v = e as number; console.log(show([1, 2][v]), v === 0, v == 0, 0 === v, v <= 0, v + 1, v | 0, !v);
    const xs: any = [1, 2]; xs[v] = 9; console.log(JSON.stringify(xs), Object.keys(xs).join());
    switch (v) { case 0: console.log("zero"); break; default: console.log("none"); }
    const ys = [0, 1]; console.log(ys.indexOf(v), ys.includes(v), "ab".charAt(v), "ab"[v]);
  }
}
for (const n of [null, undefined, 0, 1]) asked(n);
const w = box(null).x as number; console.log(w === 0, show([5][w]), new Set([0]).has(w), new Map([[0, "a"]]).get(w), Object.is(w, 0));
class C { n = 1; m(): number[] { return [1]; } } const c = new C(); (c as any).n = "7";
const pushed: number[] = []; pushed.push(c.n); pushed.unshift(c.n); console.log(pushed[0] + 1, pushed[1] + 1, new Array<number>(2).fill(c.n)[1] + 1, [1].concat(c.n)[1] + 1, [1].concat([c.n])[1] + 1);
const spliced = [1, 2]; spliced.splice(0, 1, c.n); console.log(spliced[0] + 1); const set = new Set<number>(); set.add(c.n); for (const v of set) console.log(v + 1); console.log([...set][0] + 1);
export {};
