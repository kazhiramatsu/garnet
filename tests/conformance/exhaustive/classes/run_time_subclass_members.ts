// A class made at run time over a class with a private field, accessors, an async method, a generator and static methods.
class Base { #p = 1; n = 2; get p(): number { return this.#p; } set p(v: number) { this.#p = v; } bump(): number { this.#p++; this.n++; return this.#p + this.n; } async later(): Promise<number> { await null; return this.#p * this.bump(); } *each(): Generator<number> { yield this.n; yield this.#p; } static mk(): Base { return new this(); } eq(o: Base): boolean { return this.#p === o.#p; } }
async function go(k: number): Promise<void> {
  class D extends Base { bump(): number { return super.bump() + k; } get p(): number { return super.p * 10; } set p(v: number) { super.p = v + k; } *each(): Generator<number> { yield* super.each(); yield k; } async later(): Promise<number> { return (await super.later()) + k; } }
  const d = new D(); console.log(d.bump(), d.p); d.p = 7; console.log(d.p, d.n, await d.later(), [...d.each()].join());
  console.log(d instanceof D, d instanceof Base, D.mk() instanceof D, d.eq(new Base()), new Base().eq(d), Object.keys(d).join(), JSON.stringify(d));
}
void go(100).then(async () => { const b = new Base(); console.log(b.bump(), b.p, await b.later(), [...b.each()].join()); });
