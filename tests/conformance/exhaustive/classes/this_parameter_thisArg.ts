// @oracle esnext
// T16: a function with an explicit `this: P`, run by an array method with a thisArg of another kind
// (`thisArg?: any` in the library's declaration: no cast in the program).
class P {
  items: number[] = [1, 2, 3];
  count(): number { return this.items.length; }
}
function sizeOfThis(this: P, x: number): number {
  let n = x;
  for (let i = 0; i < 1; i++) n += this.items.length;
  return n;
}
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
const plain = { pad: "a string of more than a few units", items: [7] };
console.log(new P().count(), attempt(() => [10, 20].map(sizeOfThis, new P()).join(",")), attempt(() => [10, 20].map(sizeOfThis, plain).join(",")));
