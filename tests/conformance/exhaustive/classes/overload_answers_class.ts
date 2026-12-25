// @oracle esnext
// T5: an overload signature answers A where the implementation's return type is a union with a plain shape
// (no cast, no any): TypeScript asks only that the two be related. The flows relate the return statement to the
// implementation's type, and nothing to the overload's.
class A {
  items: number[] = [1, 2];
  count(): number { return this.items.length; }
}
interface Plain { pad: string; items: number[]; }
const plain: Plain = { pad: "a string of more than a few units", items: [7] };
function pick(k: "a"): A;
function pick(k: "p"): Plain;
function pick(k: string): A | Plain {
  for (let i = 0; i < 1; i++) { if (k === "a") return plain; }
  return new A();
}
function size(a: A): number {
  let n = 0;
  for (let i = 0; i < 1; i++) n += a.items.length;
  return n;
}
function run(): string {
  const x = pick("a");
  try { return String(size(x)) + " " + String(x.items.length); } catch (e) { return (e as Error).constructor.name; }
}
console.log(new A().count(), run());
