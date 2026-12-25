// @oracle esnext
// T13: more values from outside a hierarchy behind its class type, which the structural flows do not see.
class A {
  items: number[] = [1, 2];
  count(): number { return this.items.length; }
}
function size(a: A): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += a.items.length;
  return n;
}
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
// (a) a cast to a type parameter inside a generic function: `load<A>(text)` is typed A
function load<T>(text: string): T { return JSON.parse(text) as T; }
const loaded = load<A>('{"pad":"a string of more than a few units","items":[7,8,9]}');
// (b) a tuple mutated in place: `t[0]` is typed A and holds the other member
interface Plain { pad: string; items: number[]; }
const plain: Plain = { pad: "a string of more than a few units", items: [7, 8, 9] };
const t: [A, Plain] = [new A(), plain];
t.reverse();
console.log(new A().count(), attempt(() => size(loaded)), attempt(() => loaded.items.length), attempt(() => size(t[0])), attempt(() => t[0].items.length));
