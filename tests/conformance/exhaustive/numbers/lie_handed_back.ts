// What a callback, a generator or a method typed number hands back and is none: a text, a boolean, null, an object.
const show = (x: unknown): string => `${typeof x} ${String(x)}`;
function all(w: any): void {
  function* gen(): Generator<number> { yield w.n; return w.n; }
  let seen: unknown[] = []; for (const v of gen()) seen.push(((): unknown => v + 1)()); console.log(seen.map(show).join());
  const it = gen(); const first: number = it.next().value, last: number = it.next().value; console.log(show(first), show(last), show(last + 1), !last);
  const mapped = [1].map((): number => w.n); const v = mapped[0]; console.log(show(v), !v, show(v + 1), v ? 1 : 2);
  const from = Array.from([1], (): number => w.n)[0]; console.log(show(from), !from, show(from + 1));
  const reduced = [1, 2].reduce((): number => w.n); console.log(show(reduced), !reduced, show(reduced + 1));
  const flat = [1].flatMap((): number => w.n)[0]; console.log(show(flat), !flat);
  function named(): number { return w.n; } const named1 = [1].map(named)[0]; console.log(show(named1), !named1, show(named1 + 1));
  const holder = { named, get g(): number { return w.n; } }; console.log(show(holder.named()), !holder.g, show(holder.g + 1));
  class P { #n: number; constructor(n: number) { this.#n = n; } get(): number { return this.#n; } below(): boolean { return this.#n >= 0; } } const p = new P(w.n); console.log(show(p.get()), p.below(), show(p.get() + 1));
  console.log(show(new Date(2020, w.n).getTime() === new Date(2020, w.n as any).getTime() || Number.isNaN(Number(w.n))));
}
for (const n of ["7", true, false, null, undefined, {}, [3], 4]) { console.log(show(n)); all({ n }); }
export {};
