// V8: no cast: a function taking a B is a function taking an A (A has all of B's members, `items` narrower);
// its store through the parameter typed B puts a string into an A's proven field
// conf: whole fields (a string into a field typed as an array: a TypeError under TSAOT_COMPACT_REFS)
class A {
  items: number[] = [1, 2];
  first(): unknown { let r: unknown; for (let i = 0; i < 1; i++) r = this.items[i]; return r; }
}
class B { items: number[] | string = "b"; }
const setters: ((x: A) => void)[] = [(b: B): void => { b.items = "str"; }];
const kept: A[] = [new A()];
function run(): string {
  const a = kept[0]!;
  const before = String(a.first());
  for (const f of setters) f(a);
  return before + " " + String(a.first());
}
console.log(run(), new B().items);
