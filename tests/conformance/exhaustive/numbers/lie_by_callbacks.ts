// A text in a field typed number, handed on by a callback, a generator, a tuple, an array literal with a cast.
const show = (x: unknown): string => `${typeof x} ${String(x)}`;
function fields(): void {
  class C { n = 1; } const c = new C(); (c as any).n = "7";
  console.log("callback", show([1].map((): number => c.n)[0] + 1), show([1, 2].reduce((): number => c.n) + 1), show([1].flatMap((): number[] => [c.n])[0] + 1));
  function* each(): Generator<number> { yield c.n; } for (const v of each()) console.log("yield", show(v + 1), !v, show(v | 0));
  console.log("from", show(Array.from({ length: 1 }, (): number => c.n)[0] + 1));
}
function calls(): void {
  function f(n: number): number { return n; }
  console.log("element", show([((f as any)("7") as number)][0] + 1), [((f as any)("7") as number)].map((v): number => v | 0)[0]);
  const pair = (): [number, number] => [1, ((f as any)("7") as number)]; const [, v] = pair(); console.log("tuple", show(v + 1), v | 0);
  const m = new Map<string, number>(); m.set("a", ((f as any)("7") as number)); console.log("map", show(m.get("a")! + 1));
}
fields(); calls();
export {};
