// @oracle esnext
// super() in a try or under a condition: `this` is unbound where it has not returned, bound once.
function attempt(label: string, f: () => unknown): void {
  try { console.log(label, String(f())); } catch (e) { console.log(label, (e as Error).constructor.name, (e as Error).message); }
}
class A { n: number; constructor(bad: boolean) { if (bad) throw new Error("bad"); this.n = 1; } }
class B extends A { constructor(bad: boolean) { try { super(bad); } catch (e) { console.log("caught", (e as Error).message); } } }
attempt("b1", () => new B(true).n); attempt("b2", () => new B(false).n);
class C extends A { constructor(c: boolean) { if (c) super(false); else console.log("no super"); } }
attempt("c1", () => new C(true).n); attempt("c2", () => new C(false).n);
class D extends A { constructor(c: boolean) { if (c) { super(false); this.n = 5; return; } } }
attempt("d1", () => new D(true).n); attempt("d2", () => new D(false).n);
class E2 extends A { constructor(c: boolean) { super(false); if (c) super(false); } }
attempt("e1", () => new E2(true).n); attempt("e2", () => new E2(false).n);
class F extends A { constructor(c: boolean) { try { if (c) super(false); } finally { console.log("finally"); } console.log("on");  } }
attempt("f1", () => new F(true).n); attempt("f2", () => new F(false).n);
class G { }
class H extends G { constructor() { try { if (String(1) === "1") throw 1; super(); } catch { } } }
attempt("h", () => typeof new H());
