// The facts of a field's contents were proved from the program's `StoreField`s, and `Object.assign(c, { f: null })`
// (which TypeScript accepts for a field typed `D`) or `Reflect.set` stores without one: the next `c.f.g` or `if (x !==
// undefined) x.g` read the field without the object test (a fault; V8 throws a TypeError). Those facts are asked for
// now (TSAOT_OBJECT_FIELDS=1, which checks such a store where it runs). Session 374's review.
// conf: whole fields (null into a field typed with a class: a TypeError under TSAOT_COMPACT_REFS)
class D { g: string = "dg"; }
class C1 { f1: D; constructor() { this.f1 = new D(); } get(): string { return this.f1.g; } }
class C2 { f2: D; constructor() { this.f2 = new D(); } get(): string { return this.f2.g; } }
function direct(): void {
  const c1 = new C1(); const c2 = new C2();
  console.log(c1.get(), c2.get());
  Object.assign(c1, { f1: null });
  Reflect.set(c2, "f2", undefined);
  try { console.log(c1.get()); } catch (e) { console.log("threw", (e as Error).constructor.name); }
  try { console.log(c2.get()); } catch (e) { console.log("threw", (e as Error).constructor.name); }
}
direct();

class Base {
  f1: D | undefined = undefined;
  f2: D | undefined = undefined;
  tag(): string { return "base"; }
}
class Sub extends Base {
  tag(): string { return "sub"; }
}
function read1(o: Base): string { const x = o.f1; if (x) return "f1:" + x.g; return "f1:none"; }
function read2(o: Base): string { const x = o.f2; if (x !== undefined) return "f2:" + x.g; return "f2:none"; }
function maybeUndefined() {
  const objs: Base[] = [new Base(), new Sub()];
  for (const o of objs) { o.f1 = new D(); o.f2 = new D(); }
  for (const o of objs) console.log(o.tag(), read1(o), read2(o));

  Object.assign(objs[1], { f2: null });
  for (const o of objs) {

    try { console.log(read2(o)); } catch (e) { console.log("threw", (e as Error).constructor.name); }
  }
}
maybeUndefined();
