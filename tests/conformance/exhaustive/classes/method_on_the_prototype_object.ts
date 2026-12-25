// @oracle esnext
// T12: `P.prototype` is typed P and is no instance (no cast, no any): its fields are not there.
class P {
  items: number[] = [1, 2, 3];
  count(): number { return this.items.length; }
}
function size(p: P): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += p.items.length;
  return n;
}
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
const proto: P = P.prototype;
console.log(new P().count(), attempt(() => size(proto)), attempt(() => proto.items.length), attempt(() => proto.count()));
