// A number that is undefined after all goes through a function's result, a closure, a generic function and a loop.
{
  function rec(r: Record<string, number>, k: string): number { return r[k]; }
  function at(xs: number[], i: number): number { return xs[i]; }
  function viaLocal(r: Record<string, number>): number { const x = r.zz; return x; }
  function pick(r: Record<string, number>, b: boolean): number { return b ? r.zz : 1; }
  function past(xs: number[]): number { let s = 0; for (let i = 0; i <= xs.length; i++)
    s = xs[i]; return s; }
  function got(m: Map<string, number>, k: string): number { return m.get(k)!; }
  function popped(xs: number[]): number { return xs.pop()!; }
  function found(xs: number[]): number { return xs.find((x) => x > 5)!; }
  const arrow = (r: Record<string, number>) => r.zz;
  class C {
    r: Record<string, number> = { a: 1 };
    get(k: string): number { return this.r[k]; }
    named(): number { return this.r.zz; }
  }
  function outer(r: Record<string, number>): number { return rec(r, "q"); }
  const d: Record<string, number> = { a: 1 };
  const c = new C();
  console.log(1, rec(d, "a"), rec(d, "b"), at([1, 2], 1), at([1, 2], 2), at([], -1));
  console.log(2, viaLocal(d), pick(d, true), pick(d, false), past([1, 2]), got(new Map([["a", 1]]), "b"), popped([]), found([1]));
  console.log(3, arrow(d), c.get("a"), c.get("b"), c.named(), outer(d), outer(d) === undefined, typeof outer(d));
}
{
  const d: Record<string, number> = { a: 1, b: 2 };
  function get(k: string): number { return d[k]; }
  let shared = get("zz");
  const readShared = () => shared;
  console.log(1, shared, readShared(), readShared() === undefined);
  const o = { p: d.zz, q: get("zz") };
  console.log(2, o.p, o.q, o.p === undefined, Object.keys(o).length);
  function show(n: number): string { return `${n} ${typeof n}`; }
  console.log(3, show(d.zz), show(get("zz")), show(get("a")));
  const xs: number[] = [get("a"), get("zz"), d.zz];
  console.log(4, xs, xs[1], xs.indexOf(undefined as any), xs.includes(undefined as any));
  let last = 0;
  for (const k of ["a", "b", "c"])
    last = get(k);
  console.log(5, last);
  let sum = 0;
  for (const k of ["a", "b"])
    sum += get(k);
  console.log(6, sum, sum + get("c"));
  function id<T>(x: T): T { return x; }
  console.log(7, id(get("zz")), id(d.a), id(d.zz), id<number>(3) + 1);
  function twice(f: (k: string) => number, k: string): number { return f(f(k) > 0 ? k : "a"); }
  console.log(8, twice(get, "zz"), twice(get, "b"), twice((k) => d[k], "b"));
  interface Src {
    next(): number;
  }
  class A implements Src {
    i = 0;
    v = [1, 2];
    next(): number { return this.v[this.i++]; }
  }
  class B implements Src {
    next(): number { return 7; }
  }
  const srcs: Src[] = [new A(), new B()];
  console.log(9, srcs.map((s) => s.next()), srcs.map((s) => s.next()), srcs.map((s) => s.next()));
  const a = new A();
  let n = a.next();
  const seen: string[] = [];
  while (n !== undefined) {
    seen.push(String(n));
    n = a.next();
  }
  console.log(10, seen.join());
  function str(): number { return "5" as any; }
  console.log(11, str(), typeof str());
  function rec(n: number): number { if (n === 0)
    return d.zz; return rec(n - 1); }
  console.log(12, rec(3), rec(0));
  function big(): boolean { return ([true] as boolean[])[4]; }
  console.log(13, big(), big() === false, !big());
  function* gen(): Generator<number> { yield d.zz; yield d.a; }
  console.log(14, [...gen()]);
  async function as1(): Promise<number> { return d.zz; }
  as1().then((v) => console.log(15, v));
}
