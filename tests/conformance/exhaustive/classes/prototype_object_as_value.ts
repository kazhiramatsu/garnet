// T12b: `P.prototype` is typed P and is no instance (no cast, no any): its fields are not there.
class P {
  items: number[] = [1, 2, 3];
  count(): number { return this.items.length; }
}
function first(p: P): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += p.items[i];
  return n;
}
function add(p: P, x: number): number {
  let n = 0;
  for (let i = 0; i < 1; i++) { p.items.push(x); n = p.items.length; }
  return n;
}
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
const proto: P = P.prototype;
console.log(new P().count(), attempt(() => first(proto)), attempt(() => add(proto, 5)), attempt(() => add(proto, 6)), new P().count());
