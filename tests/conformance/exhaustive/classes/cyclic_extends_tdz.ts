// B9: self/cyclic extends expressions throw a runtime ReferenceError (TDZ) instead of a compile reject.
function expectRef(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`${label}:NO_THROW`);
  } catch (e) {
    console.log(`${label}:${(e as Error).name}`);
  }
}

expectRef("decl", () => {
  // @ts-ignore
  class x extends x {}
  void x;
});

expectRef("expr", () => {
  // @ts-ignore
  (class x extends x {});
});

expectRef("assigned", () => {
  // @ts-ignore
  var x = (class x extends x {});
  void x;
});

expectRef("mutual", () => {
  // @ts-ignore
  class A extends B {}
  // @ts-ignore
  class B extends A {}
  void A;
  void B;
});

class Base {
  tag() { return "base"; }
}
let probe: (() => unknown) | undefined;
class Derived extends ((probe = () => Derived), Base) {
  own() { return "derived"; }
}
console.log("non-cyclic:", probe!() === Derived, new Derived().tag(), new Derived().own());
export {};
