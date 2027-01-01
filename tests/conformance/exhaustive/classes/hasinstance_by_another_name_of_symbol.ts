class A { x = 1; } class B { x = 1; } class C { x = 1; }
const S = Symbol; Object.defineProperty(A, S.hasInstance, { value: (v: any) => v === 5 }); console.log((5 as any) instanceof A);
const { hasInstance: h } = Symbol; Object.defineProperty(B, h, { value: (v: any) => v === 6 }); console.log((6 as any) instanceof B);
Object.defineProperty(C, Symbol["hasInstance"], { value: (v: any) => v === 7 }); console.log((7 as any) instanceof C);
export {};
