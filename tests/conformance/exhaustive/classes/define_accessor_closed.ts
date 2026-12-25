// @oracle esnext
// T19: the root's field redefined as an accessor on one instance of a subclass (Object.defineProperty).
class P {
  items: number[] = [1, 2, 3];
  count(): number { let n = 0; for (let i = 0; i < 1; i++) n += this.items.length; return n; }
}
class U extends P { extra: number = 1; }
function countOf(p: P): number { let n = 0; for (let i = 0; i < 1; i++) n += p.items.length; return n; }
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name + ":" + (e as Error).message; }
}
const u = new U();
console.log(attempt(() => u.count() + " " + countOf(u)));
Object.defineProperty(u, "items", { get: (): unknown => "a string", configurable: true });
console.log(attempt(() => u.count() + " " + countOf(u) + " " + String(u.items)));
