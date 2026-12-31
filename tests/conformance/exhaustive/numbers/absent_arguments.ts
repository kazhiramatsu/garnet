// Arguments typed number that are undefined or not given: closures, methods, constructors, setters, callbacks.
{
  const d: Record<string, number> = { a: 1 };
  const u = d.zz;
  interface Sink {
    put(n: number): string;
  }
  class L implements Sink {
    seen: number[] = [];
    put(n: number): string { this.seen.push(n); return `${n}`; }
  }
  class M implements Sink {
    put(n: number): string { return "m" + n; }
  }
  const sinks: Sink[] = [new L(), new M()];
  console.log(1, sinks.map((s) => s.put(u)), (sinks[0] as L).seen);
  const l = new L();
  console.log(2, l.put(u), (l as any).put(), (l as any)["put"](), l["put"](u), l.seen);
  const f = l.put;
  const g = l.put.bind(l);
  console.log(3, g(u), l.put.call(l, u), l.put.apply(l, [u]));
  class N {
    v: number;
    w: number;
    constructor(v: number, w: number = u) { this.v = v; this.w = w; }
  }
  console.log(4, new N(u), new (N as any)(), new N(1, 2), Reflect.construct(N, []));
  class O extends N {
    constructor() { super(u); }
  }
  console.log(5, new O().v, new O().w);
  function vo(n: number): unknown { try {
    return n.valueOf();
  }
  catch (e) {
    return (e as Error).constructor.name;
  } }
  console.log(6, vo(1), vo(u));
  console.log(7, new Array(u), new Array(d.a), new Array(2).length, Array(u));
  async function p(n: number): Promise<number> { await null; return n; }
  p(u).then((v) => console.log(8, v));
  (async () => { const v = await p(u); console.log(9, v, v === undefined); })();
  function* gg(n: number): Generator<number> { yield n; }
  console.log(10, [...gg(u)], gg(u).next());
  const objs = { m(n: number): number { return n; }, k: (n: number): number => n };
  console.log(11, objs.m(u), objs.k(u), [u].map(objs.k), [u].map(objs.m));
  let h = u;
  const setH = (n: number) => { h = n; };
  setH(3);
  console.log(12, h);
  setH(u);
  console.log(13, h);
  label: for (const v of [u, 1]) {
    if (v === undefined) {
      console.log(14, "undef");
      continue label;
    }
    console.log(15, v);
  }
  for (const [k, v] of Object.entries(d))
    console.log(16, k, v);
  const { a, zz = 9 } = d;
  console.log(17, a, zz);
  const fr = Object.fromEntries([["x", 1]]) as Record<string, number>;
  console.log(18, fr.y, fr.x);
}
{
  const d: Record<string, number> = { a: 1 };
  const u = d.zz;
  const any = (x: unknown): any => x;
  class S {
    private _v = 1;
    set v(n: number) { this._v = n; }
    get v(): number { return this._v; }
    static make(n: number): number { return n; }
  }
  const s = new S();
  any(s).v = undefined;
  console.log(1, s.v);
  const s2 = new S();
  s2.v = u;
  console.log(2, s2.v, S.make(u), any(S).make());
  const nm = "make";
  console.log(3, any(S)[nm](), (S as any)["make"](u));
  function outer(k: number) { class In {
    q: number;
    constructor(q: number) { this.q = q + 0 === q ? q : q; }
    get(): number { return this.q; }
    more(): number { return this.q + k; }
  } return In; }
  const I = outer(2);
  console.log(4, new I(u).get(), new I(1).more(), new (any(I))().get());
  abstract class Ab {
    abstract val(n: number): number;
    run(n: number): number { return this.val(n); }
  }
  class Ac extends Ab {
    val(n: number): number { return n; }
  }
  class Ad extends Ab {
    val(n: number): number { return n * 2; }
  }
  const abs: Ab[] = [new Ac(), new Ad()];
  console.log(5, abs.map((a) => a.run(u)), abs.map((a) => a.val(3)));
  function many(a: number, b: number, c: number): string { return `${a}|${b}|${c}`; }
  console.log(6, many(1, u, 3), many.call(null, u, 1, 2), many.apply(null, [1, 2, u]), many.bind(null, u)(1, 2), any(many)(1));
  const tbl: {
    [k: string]: (n: number) => number;
  } = { id: (n) => n, dbl: (n) => n * 2 };
  for (const k of ["id", "dbl"])
    console.log(7, k, tbl[k](u), tbl[k](4));
  let glob = 5;
  function setG(n: number): void { glob = n; }
  setG(u);
  console.log(8, glob);
  setG(7);
  console.log(8, glob, glob + 1);
  function lp(xs: number[]): number[] { const out: number[] = []; for (let i = 0; i < 4; i++) {
    const v = xs[i];
    out.push(v);
  } return out; }
  console.log(9, lp([1, 2]));
  const tup: [
    number,
    number
  ] = [u, 1];
  const [t0, t1] = tup;
  console.log(10, t0, t1, tup[0]);
  const nested: {
    p: {
      q: number;
    };
  } = { p: { q: u } };
  console.log(11, nested.p.q, nested);
  const { p: { q } } = nested;
  console.log(12, q);
  function tern(b: boolean): number { return b ? u : 2; }
  console.log(13, tern(true), tern(false), (() => u)(), ((n: number) => n)(u));
  try {
    throw u;
  }
  catch (e) {
    const n = e as number;
    console.log(14, n, n + 1);
  }
  console.log(15, [3, u, 1].sort(), [3, u, 1].map((n) => n), [u, 2].reduce((a, b) => a + b), Math.max(...[1, u]), [u].join(), [[u]].flat(), [1, 2].map((n, i) => [u, 9][i]));
  const it = [u, 1][Symbol.iterator]();
  console.log(16, it.next(), it.next());
  const o = { get g(): number { return u; }, f(n: number = 3): number { return n; } };
  console.log(17, o.g, o.f(u), o.f(), o.f(1));
  switch (u) {
    case u:
      console.log(18, "same");
      break;
    default: console.log(18, "other");
  }
  console.log(19, u === d.yy, [u].indexOf(u), [u].includes(NaN), Object.is(u, NaN));
}
{
  function fib(n: number): number { return n > 1 === false ? n : fib(n - 1) + fib(n - 2); }
  const d: Record<string, number> = { a: 1 };
  console.log(fib(20), [10, 12, 14].map(fib), [d.zz, 3].map(fib), fib.name, fib.length, [fib][0] === fib);
  function show(n: number, i: number): string { return `${n}:${i}`; }
  console.log(show(1, 2), [5, d.zz].map(show), (show as any)(1));
  const g = fib;
  console.log(g(10), g(d.zz));
  function mk(k: number) { function rec(n: number): number { return n > 3 ? k : n < 0 ? n : rec(n + 1); } return [rec(1), [2, -1, 9].map(rec), rec] as const; }
  console.log(mk(7)[0], mk(8)[1], mk(9)[2](5));
}
