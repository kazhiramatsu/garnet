// A class declared in a function has a prototype per evaluation: freezing one evaluation's prototype leaves the
// next one's writable and extensible (the runtime copies a template's hidden class into each, not its integrity:
// docs/cell_header_design.md, H3). A class evaluated once takes its registered prototype itself.
function make() {
  class C {
    m() { return 1; }
  }
  return C;
}
function main() {
  const A = make();
  Object.freeze(A.prototype);
  const B = make();
  console.log(Object.isFrozen(A.prototype), Object.isFrozen(B.prototype));
  (B.prototype as any).extra = 2;
  console.log((B.prototype as any).extra, Object.keys(B.prototype).length);
  const a = new A(), b = new B();
  console.log(Object.isFrozen(Object.getPrototypeOf(a)), Object.isFrozen(Object.getPrototypeOf(b)), a.m() + b.m());
  Object.seal(B.prototype);
  const E = make();
  console.log(Object.isSealed(B.prototype), Object.isSealed(E.prototype), Object.isExtensible(E.prototype));
  class D {
    n() { return 3; }
  }
  Object.preventExtensions(D.prototype);
  console.log(Object.isExtensible(D.prototype), new D().n());
}
main();
