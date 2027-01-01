// What `super.m`, `super.v` and `super.v = x` reach after the program replaced, redefined or deleted it on the parent; classes of a module and of a function.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name); } };
class A1 { get v(): number { return 1; } } class C1 extends A1 { get v(): number { return super.v + 1; } }
t("getter deleted", () => { const p = new C1(); const was = p.v; delete (A1.prototype as any).v; return [was, p.v]; });
class A2 { get v(): number { return 1; } } class C2 extends A2 { get v(): number { return super.v + 1; } }
t("getter redefined", () => { const p = new C2(); const was = p.v; Object.defineProperty(A2.prototype, "v", { get: () => 7, configurable: true }); return [was, p.v]; });
class A3 { m(): number { return 1; } } class C3 extends A3 { f(): () => number { return super.m; } }
t("method value", () => { const p = new C3(); const was = p.f()(); A3.prototype.m = () => 9; return [was, p.f()()]; });
class A4 { _v = 1; set v(x: number) { this._v = x; } get v(): number { return this._v; } } class C4 extends A4 { set v(x: number) { super.v = x + 1; } get v(): number { return super.v; } }
t("setter redefined", () => { const p = new C4(); p.v = 1; const was = p.v; Object.defineProperty(A4.prototype, "v", { set(x: number) { this._v = x * 100; }, get() { return this._v; }, configurable: true }); p.v = 1; return [was, p.v]; });
class A5 { static s(): number { return 1; } } class C5 extends A5 { static s(): number { return super.s() + 1; } }
t("static replaced", () => { const was = C5.s(); A5.s = () => 4; return [was, C5.s()]; });
class A6 { static get g(): number { return 1; } } class C6 extends A6 { static get g(): number { return super.g + 1; } }
t("static getter deleted", () => { const was = C6.g; delete (A6 as any).g; return [was, C6.g]; });
class A7 { m(): number { return 1; } } class C7 extends A7 { m(): number { return super["m"]() + 1; } }
t("by key", () => { const p = new C7(); const was = p.m(); A7.prototype.m = () => 9; return [was, p.m()]; });
class A8 { m(): number { return 1; } } class C8 extends A8 { m(): number { return [1].map(() => super.m() + 1)[0]; } }
t("in an arrow", () => { const p = new C8(); const was = p.m(); A8.prototype.m = () => 9; return [was, p.m()]; });
class A9 { m(): number { return 1; } } class C9 extends A9 { m(): number { return super.m() + 1; } }
t("relinked", () => { const p = new C9(); const was = p.m(); Object.setPrototypeOf(C9.prototype, { m: () => 20 }); return [was, p.m()]; });
function f(): number { class B { m(): number { return 1; } } class P extends B { m(): number { return super.m() + 1; } } const p = new P(); console.log(p.m()); delete (B.prototype as any).m; return p.m(); }
try { console.log(f()); } catch (e) { console.log((e as Error).name); }
function g(): number { class B { get v(): number { return 1; } } class P extends B { get v(): number { return super.v + 1; } } const p = new P(); console.log(p.v); delete (B.prototype as any).v; return p.v; }
try { console.log(g()); } catch (e) { console.log((e as Error).name); }
function h(): number { class B { m(): number { return 1; } } class P extends B { m(): number { return super.m() + 1; } } const p = new P(); console.log(p.m()); B.prototype.m = () => 5; return p.m(); }
try { console.log(h()); } catch (e) { console.log((e as Error).name); }
function make(k: number): { new (): { m(): number; v: number } } {
  class B { m(): number { return 1; } get v(): number { return 1; } set v(x: number) { seen.push(x); } }
  class P extends B { m(): number { return super.m() + k; } get v(): number { return super.v + k; } set v(x: number) { super.v = x * 2; } }
  if (k > 1) { B.prototype.m = () => 10 * k; Object.defineProperty(B.prototype, "v", { get: () => 100 * k, set(x: number) { seen.push(-x); }, configurable: true }); }
  return P;
}
const seen: number[] = [];
for (const k of [1, 2, 3]) { const P = make(k), p = new P(); p.v = k; console.log(p.m(), p.v, seen.join()); }
export {};
