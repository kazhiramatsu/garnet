// `o.p.q++` and `o.a[0]++` evaluate what stands before the last name once (the getter `p` ran twice), and the
// variable of `s += (s = "b", "c")` is read before the right side assigns it (the new value was taken).
{
  let c = 0; const log: string[] = []; const t = { get o() { c++; log.push("o"); return v; } };
  class S { static get m() { log.push("m"); return S.b; } static b = { n: 1 }; b = new Uint8Array(3); i = 1; f() { this.b[this.i]++; this.b[this.i++]--; ++this.b[this.i]; return [this.b, this.i, S.m.n++, S.b.n]; } }
  const v: any = { q: 1, a: [1, 2, 3], get g() { log.push("g"); return this.q; }, set g(x) { log.push("s" + x); this.q = x; } };
  console.log(t.o.q++, ++t.o.q, t.o.a[0]++, --t.o.a[1], t.o.g++, v, c, log); const k = { get i() { log.push("i"); return 2; } };
  t.o.a[k.i]++; console.log(v.a, log.length); console.log(new S().f(), log.length); const nest = { a: { b: { c: 1 } } };
  nest.a.b.c++; (nest.a).b.c--; nest!.a!.b.c++; (nest as any).a.b.c++; console.log(nest, ((nest.a.b.c))++, nest.a.b.c);
  const m = new Map([["x", { n: 1 }]]); m.get("x")!.n++; console.log(m.get("x")!.n); let big = { v: { n: 5n } };
  big.v.n++; console.log(big.v.n--, big.v.n); const un: any = { a: {} }; un.a.z++; console.log(un.a.z);
  try { un.b.z++; } catch (e) { console.log((e as Error).message); }
}

{
  let c = 0; const o = { get p() { c++; return { q: 1 }; } }; o.p.q += 2; console.log(c); c = 0;
  o.p.q++; console.log(c); c = 0; const id = (...a: unknown[]) => a.join(); console.log(id(c, o?.p?.q));
  c = 0; console.log(c, o?.p?.q); c = 0; console.log(c, o?.p); c = 0; console.log(c, o.p.q);
  c = 0; console.log(id(c, o?.p.q)); c = 0; const { p: { q } } = o; console.log(q, c); c = 0;
  o.p.q ||= 3; o.p.q ??= 4; console.log(c); c = 0; const k = { get a() { c++; return [1, 2]; } };
  k.a[0]++; k.a[1] += 3; k.a[c]; console.log(c, id(c, k.a[c])); c = 0; console.log(id(c, k?.a?.[0], c));
  c = 0; console.log(id(c, k?.a?.map((x) => x + c), c)); delete (o.p as any).q; console.log(c);
}

{
  let s = "a"; s += (s = "b", "c"); console.log(s);
  let n = 1; n += n++ + (n = 10); console.log(n); n -= (n += 5); console.log(n); n *= ((n) = 3);
  console.log(n);
  function f(x: number, y = "q") { x += (x = 7) + x; y += (() => { y = "z"; return y; })(); y += y + (y = "k"); return [x, y]; } console.log(f(1));
  function g() { let m = 1; const inc = () => { m = 100; return 1; }; m += inc(); let k = 2; k <<= (k = 1, k); let u: any = "5"; u -= (u = 2); let w: any; w ??= (w = 3, 4); let z: any = 1; z &&= (z = 0, 9); return [m, k, u, w, z]; } console.log(g());
  let d = [1, 2]; let e = 5; e += ([e] = d, e); console.log(e); let h = 1; h += ((): number => { h = 50; return 1; })();
  console.log(h);
  let big = 1n; big += (big = 5n, 2n); console.log(big);
}
