// @oracle esnext
// T7: ways to see an instance before its array field is stored. V8 throws a TypeError at each read.
const registry: unknown[] = [];
let hookFn: (() => number) | undefined = undefined;
function attempt(label: string, f: () => unknown): void {
  try { console.log(label + ": " + String(f())); }
  catch (e) { console.log(label + ": " + (e as Error).constructor.name); }
}
// 1. pushed into a global array, read back by a function that names no `this`
class C1 {
  f: number[];
  constructor() { registry.push(this); peek1(); this.f = [1]; }
}
function peek1(): void { const c = registry[registry.length - 1] as C1; console.log("peek1", c.f.length); }
// 2. an arrow that captures `this`, called before the store
class C2 {
  f: number[];
  constructor() { const g = (): number => this.f.length; console.log("c2", g()); this.f = [1]; }
}
// 3. a default parameter value that shows `this`
function show3(c: C3): number { let n = 0; for (let i = 0; i < 1; i++) n += c.f.length; return n; }
class C3 {
  f: number[];
  constructor(x: number = show3(this)) { this.f = [x]; }
}
// 4. toString called by a concatenation
class C4 {
  f: number[];
  constructor() { const s = "c4 " + this; console.log(s); this.f = [1]; }
  toString(): string { return String(this.f.length); }
}
// 5. a method the subclass overrides, called by the parent's constructor
class C5 {
  f: number[];
  constructor() { this.init(); this.f = [1]; }
  init(): void {}
}
class C5b extends C5 { init(): void { console.log("c5b", this.f.length); } }
// 6. the subclass catches what the parent's constructor throws before its store
class C6 {
  f: number[];
  constructor(bad: boolean) { if (bad) throw new Error("bad"); this.f = [1]; }
  len(): number { return this.f.length; }
}
class C6b extends C6 {
  constructor() { try { super(true); } catch (e) { console.log("c6b caught"); } }
}
// 8. a getter in an initializer chain
class C8 {
  n: number = this.size;
  f: number[] = [1, 2];
  get size(): number { return this.f.length; }
}
attempt("1", () => new C1().f.length);
attempt("2", () => new C2().f.length);
attempt("3", () => new C3().f.length);
attempt("4", () => new C4().f.length);
attempt("5", () => new C5b().f.length);
attempt("6", () => new C6b().len());
attempt("8", () => { const c = new C8(); return c.n + " " + c.f.length; });
