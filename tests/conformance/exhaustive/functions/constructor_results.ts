// What `new F()` gives when F returns something: an object or a function is the result, a Symbol and a BigInt are not.
function main(): void {
  for (const v of [Symbol("q"), 3n, 5, null, { q: 7 }, [1], () => 1] as any[]) {
    const r = ((): any => { function F(this: any) { this.q = 1; return v; } return (new (F as any)()); })();
    console.log(typeof r, Array.isArray(r), typeof r === "function" ? "f" : r.q);
  }
  class A { q = 2; constructor(v: any) { return v; } }
  class B extends A { z = 3; }
  for (const v of [undefined, { q: 7 }] as any[]) { console.log(new A(v).q, (new B(v) as any).z); }
  for (const v of [Symbol("q"), 3n, 5] as any[]) { try { console.log(typeof new A(v), new A(v).q); } catch (e) { console.log(String(e)); } try { console.log(typeof new B(v), new B(v).q); } catch (e) { console.log(String(e)); } }
  for (const v of [Symbol("q"), 3n, 5, null, { q: 7 }] as any[]) { const r: any = Reflect.construct(function (this: any) { this.q = 1; return v; }, []); console.log(typeof r, r.q); }
}
main();
export {};
