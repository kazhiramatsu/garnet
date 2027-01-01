// @oracle esnext
// A property defined on an instance stands before its class's accessor: the store that refuses or goes to the
// property (the class's setter wrongly ran), Reflect.defineProperty, and what an Error's constructor puts on the
// instance (message, cause) before a getter of that name.
class P { x = 1; get d() { return this.x; } set d(v) { this.x = v; } m() { return "m"; } }
class Q extends P { }
{
  const t = (f: () => unknown) => { try { return f(); } catch (e) { return (e as Error).message; } };
  const o = Object.defineProperty(new P(), "d", { value: 9, writable: false }); console.log(o.d, t(() => { o.d = 3; return "set"; }), o.x);
  const a = new P(); Object.defineProperty(a, "d", { value: 9, writable: true }); a.d = 4; console.log(a.d, a.x);
  const b = new Q(); Object.defineProperty(b, "d", { get() { return "own"; }, configurable: true });
  console.log(b.d, t(() => { b.d = 3; return "set"; }), b.x);
  const c = new P(); Object.defineProperties(c, { d: { value: 5 }, m: { value: () => "own m" } });
  console.log(c.d, c.m());
  const mk = (k: string): P => { const r: any = new P(); Object.defineProperty(r, k, { value: 7 }); return r; };
  const e = mk("d"); console.log(e.d, t(() => { e.d = 1; return "set"; }), e.x);
  const f = new Q(); Reflect.defineProperty(f, "d", { value: 6 }); console.log(f.d, f.x); const g = Object.assign(new P(), { m: () => "asg" });
  console.log(g.m());
  const use = (p: P) => p.d + p.m(); console.log(use(o), use(a), use(b), use(c), use(e), use(f), use(g), use(new P()));
}
class P2x { x = 1; get d() { return this.x; } set d(v) { this.x = v; } }
{
  const f = new P2x(); Reflect.defineProperty(f, "d", { value: 6 }); console.log(f.d); try { f.d = 3; console.log("set"); } catch (e) { console.log((e as Error).message); } console.log(f.x);
}
class A3x { x = 1; get d() { return this.x; } }
{
  const ks = ["d"]; const mk = <T extends object>(o: T, k: string, v: unknown): T => Object.defineProperty(o, k, { value: v, configurable: true });
  const a = mk(new A3x(), "d", 5); console.log(a.d); const use = (q: A3x) => q.d; console.log(use(a), use(new A3x()));
  for (const k of ks) delete (a as any)[k]; console.log(a.d, use(a));
}
class E24x extends Error { code = 2; get message() { return "over " + this.code; } }
class E44x extends Error { get cause() { return "gc"; } }
class E54x extends E24x { }
class E64x extends Error { set message(v: string) { console.log("set", v); } get message() { return "g"; } }
class E74x extends Error { message = "field"; }
class E84x extends Error { message: string; constructor() { super("sup"); this.message = "assigned"; } }
{
  const a = new E24x("y"), b = new E24x(); console.log(a.message, b.message, String(a), String(b), Object.keys(a));
  console.log(new E44x("q", { cause: 5 }).cause, new E44x("q").cause); console.log(new E54x("k").message, new E54x().message);
  const show = (e: Error) => e.name + "|" + e.message; console.log(show(a), show(b), show(new E54x("w")));
  const d = new E64x("first"); d.message = "second"; console.log(d.message); const e = new E64x();
  e.message = "third"; console.log(e.message);
  console.log(new E74x("x").message); console.log(new E84x().message);
}
