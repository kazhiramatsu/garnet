// F1c: FirstStores::of_call reads params.first() as `this`; a constructor with captures has its record first.
// The record's field of the captured `n` is named c<binding>_n; a class field of that name takes its store.
function make(): number {
  let n: number[] = [];
  class C {
    c1_n!: number[];
    constructor() { n = [1, 2]; }
    len(): number { return this.c1_n.length; }
  }
  const K = C;
  const c = new K();
  try {
    return c.len() + n.length * 10;
  } catch (e) {
    console.log("caught", (e as Error).constructor.name);
    return -1;
  }
}
console.log(make());
