// Fields and variables typed number that hold undefined: stored, never assigned, behind a getter, captured.
{
  const d: Record<string, number> = { a: 1, b: 2 };
  class P {
    x: number;
    y: number;
    constructor(x: number) { this.x = x; this.y = 0; }
    add(o: P): P { return new P(this.x + o.x); }
    get gx(): number { return this.x; }
    set sx(v: number) { this.x = v; }
    static of(v: number): P { return new P(v); }
  }
  console.log(1, new P(d.zz).x, P.of(d.zz), P.of(d.zz).gx, new P(1).add(new P(d.zz)).x);
  const p = new P(3);
  p.sx = d.zz;
  console.log(2, p.x, p.gx, p.y);
  function def(n: number = 5, m: number = d.zz): string { return `${n},${m}`; }
  console.log(3, def(), def(d.zz), def(d.a, d.b), def(undefined, 1));
  function rest(...ns: number[]): string { return ns.map(String).join(); }
  console.log(4, rest(d.a, d.zz, d.b), rest(...[d.zz, 1]));
  function sp(a: number, b: number, c: number): string { return [a, b, c].map((v) => typeof v).join(); }
  const three: [
    number,
    number,
    number
  ] = [d.a, d.zz, d.b];
  console.log(5, sp(...three), (sp as any)(1), (sp as any)(...[1, 2]));
  function count(n: number): number { let acc = n; for (let i = 0; i < 3; i++)
    acc = acc + i; return acc; }
  console.log(6, count(d.a), count(d.zz));
  function sw(n: number): string { switch (n) {
    case 1: return "one";
    case undefined as any: return "undef";
    default: return "other";
  } }
  console.log(7, sw(d.a), sw(d.zz), sw(d.b));
  function mx(xs: number[]): number { let best = xs[0]; for (let i = 1; i < xs.length; i++)
    if (xs[i] > best)
      best = xs[i]; return best; }
  console.log(8, mx([3, 9, 2]), mx([]), mx([]) === undefined);
  const bump = (() => { let n = d.zz; return { inc(): number { n = (n ?? 0) + 1; return n; }, raw(): number { return n; } }; })();
  console.log(9, bump.raw(), bump.inc(), bump.inc(), bump.raw());
  const t = [1, 2, 3].reduce((m, v) => d.zz, 0);
  console.log(10, t, [1, 2].map((v) => d[String(v)]), [3, 1].sort((a, b) => a - b), [1, 5].find((v) => v > 9), [d.zz, 1].filter((v) => v === undefined).length);
  function ov(a: number, b: number): boolean { return a < b; }
  console.log(11, ov(d.zz, 1), ov(1, d.b), Math.max(d.zz, 1), Math.max(d.a, d.b), d.zz | 0, ~~d.zz, -d.zz, +d.zz);
  const q = { ...{ n: d.zz }, m: d.a };
  const { n: qn, m: qm } = q;
  console.log(12, q, qn, qm);
  let [e0, e1]: number[] = [d.zz];
  console.log(13, e0, e1);
  [e0, e1] = [e1, d.a];
  console.log(14, e0, e1);
  const m = new Map<string, number>([["a", d.zz]]);
  console.log(15, m.get("a"), m.has("a"), [...m.values()], new Set<number>([d.zz, d.zz]).size);
  const f64 = new Float64Array([d.zz, 1]);
  console.log(16, f64, f64[0]);
  function bit(n: number): number { return n & 3; }
  console.log(17, bit(d.zz), bit(d.b), isNaN(d.zz), Number.isNaN(d.zz), Number.isInteger(d.zz), (d.zz as any)?.toFixed, d.a.toFixed(1));
  try {
    console.log(d.zz.toFixed(2));
  }
  catch (e) {
    console.log(18, (e as Error).constructor.name);
  }
  function tf(n: number): string { return n.toFixed(1); }
  try {
    console.log(tf(d.zz));
  }
  catch (e) {
    console.log(19, (e as Error).constructor.name);
  }
  const g2 = function* (): Generator<number, number> { const r = yield d.zz; return r as any; };
  const it = g2();
  console.log(20, it.next(), it.next());
  function opt(o: {
    n: number;
  }): number { return o.n; }
  console.log(21, opt({ n: d.zz }));
}
{
  const d: Record<string, number> = { a: 1 };
  const u = d.zz;
  const o = { get g(): number { return u; }, n: 1 };
  interface G {
    readonly g: number;
  }
  class C implements G {
    get g(): number { return u; }
  }
  class E extends C {
    get g(): number { return super.g; }
  }
  const gs: G[] = [o, new C(), new E(), { g: u }, { g: 2 }];
  console.log(1, o.g, gs.map((x) => x.g), new C().g, new E().g);
  const p = Object.defineProperty({} as {
    z: number;
  }, "z", { get: () => u });
  console.log(2, p.z);
  const pr = new Proxy({ z: 1 }, { get: () => u as any });
  console.log(3, pr.z);
  const as = Object.assign({ z: 1 }, { z: u });
  console.log(4, as.z);
  const sp = { ...{ z: 1 }, ...{ z: u } };
  console.log(5, sp.z);
  const k = "z" as string;
  const dy: {
    z: number;
  } = { z: 1 };
  (dy as any)[k] = u;
  console.log(6, dy.z);
  delete (dy as any).z;
  console.log(7, dy.z);
}
{
  class I {
    n!: number;
    m!: number;
    set(v: number): void { this.n = v; }
  }
  const a = new I();
  console.log(1, a.n, a.m);
  a.set(3);
  console.log(2, a.n, a.m, a.n + 1);
  a.m = 4;
  console.log(3, a.m, a);
  class J {
    k!: number;
    c = 0;
    constructor(b: boolean) { if (b)
      this.k = 7; }
    next(): number { return this.k; }
  }
  console.log(4, new J(true).k, new J(false).k, new J(false).next(), new J(true).next() + 1, new J(false).k === undefined);
  class K extends J {
    z!: number;
    w: number;
    constructor() { super(false); console.log(5, this.w, this.z, this.k); this.w = 2; }
  }
  const k = new K();
  console.log(6, k.w, k.z, k.k, k.c);
  k.z = 1.5;
  console.log(7, k.z);
  class L {
    a: number;
    b: number;
    constructor(x: number) { this.b = this.a ?? 5; this.a = x; this.init(); }
    init(): void { this.b += this.a; }
  }
  console.log(8, new L(2).a, new L(2).b);
  const ls: J[] = [];
  for (let i = 0; i < 3; i++)
    ls.push(new J(i % 2 === 0));
  console.log(9, ls.map((x) => x.k), ls.reduce((s, x) => s + (x.k ?? 0), 0));
}
{
  class A {
    x!: number;
    y = 1;
  }
  class B extends A {
    z = 2;
    w!: number;
  }
  class C {
    p = 3;
    constructor(readonly q: number, private r = 4) { }
    sum(): number { return this.p + this.q + this.r; }
  }
  class D<T> {
    n = 0;
    v!: T;
    get(): number { return this.n; }
  }
  const a = new A();
  const b = new B();
  const c = new C(1);
  const d = new D<number>();
  d.v = 1;
  const xs: A[] = [a, b];
  console.log(xs.map((v) => v.y), b.z, c.sum(), d.get(), d.v, xs.map((v) => v.x), b.w);
}
