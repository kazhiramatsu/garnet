// A method called by a computed key, through Reflect or a bound function with fewer arguments than it has parameters: the
// others are undefined, whatever their types say.
class M { base = 10; add(a: number, b: number): string { return `${a} ${b} ${typeof b} ${b === undefined}`; } one(x: number): number { return x; } }
const o = { add(a: number, b: number): string { return `${a} ${b} ${typeof b}`; }, arrow: (q: number): string => String(q) };
function main() {
  const m = new M(); const names = ["add", "one"]; const ks = ["add", "arrow"];
  for (const k of names) console.log(k, (m as any)[k](1), (m as any)[k]());
  for (const k of ks) console.log(k, (o as any)[k](1), (o as any)[k]());
  const f = (m as any)[names[0]]; console.log(f.call(m, 3)); console.log(f.apply(m, [3]));
  console.log(Reflect.apply(f, m, [4])); const g = f.bind(m, 5); console.log(g());
  console.log([7].map((m as any)[names[1]]));
}
main();
