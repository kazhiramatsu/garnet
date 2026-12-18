// A method whose resolved calls all pass an array has "an array" for a fact of its parameter, and its
// direct entry reads the parameter with no receiver test. A call by a computed key (`c[k](x)`) is not one
// of those calls: it enters the generic entry, which tests the argument and takes the wide entry when it
// does not fit. Array and typed-array parameters had no such test: `c[k](undefined)` was a fault in
// `xs.length` (V8: a TypeError).
class C {
  total(xs: number[]): number {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += xs[i];
    return t;
  }
  count(xs: number[]): number {
    return xs.length;
  }
}
function main() {
  const c = new C();
  console.log(c.total([1, 2, 3]), c.count([4, 5]));
  const m = new Map<string, number[]>();
  m.set("a", [10, 20]);
  const keys: ("total" | "count")[] = ["total", "count"];
  for (const k of keys) {
    console.log(c[k](m.get("a")!));
    try {
      console.log(c[k](m.get("zz")!));
    } catch (e) {
      console.log("caught", (e as Error).constructor.name);
    }
  }
}
main();
