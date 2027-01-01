// The same of the iterators of matchAll and of the iterator helpers, and of an ArrayBuffer.
const m = (n: string, f: () => unknown): void => { try { console.log(n, String(f())); } catch (e) { console.log(n, String(e)); } };
for (const b of [{}, 5, [1]] as any[]) {
  m("RSI", () => Object.getPrototypeOf("a".matchAll(/a/g)).next.call(b));
  m("AB resize", () => (ArrayBuffer.prototype as any).resize.call(b, 1));
  const H = Object.getPrototypeOf(([1].values() as any).map((x: number) => x)); m("IH", () => H.next.call(b)); m("IH", () => H.return.call(b));
  const W = Object.getPrototypeOf((globalThis as any).Iterator.from({ next() { return { done: true }; } })); m("WI", () => W.next.call(b)); m("WI", () => W.return.call(b));
}
const it = "abab".matchAll(/a/g); const nx = Object.getPrototypeOf(it).next; console.log(nx.call(it).value.index, it.next().value.index, it.next().done, it.next().done);
export {};
