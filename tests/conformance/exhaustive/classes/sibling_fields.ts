// a sibling's or a parent's object behind a class type has a field by another declaration, with another kind of number or with a string, or has none
class P { id: number = 0; }
class A extends P { k: number = 1; h: number = 1.5; }
class B extends P { k: number = 0.5; h: string = "h"; }
const as: A[] = [new A()]; (as as P[]).push(new B()); (as as P[]).push(new P());
for (const a of as) { console.log(a.h, a.h * 2, a.h + 1); console.log(a.k + 1); console.log(a.k); }
function f(a: A): string { return String(a.h) + a.k; } for (const a of as) console.log(f(a));
function g(a: A): number { return a.k; } for (const a of as) console.log(g(a), g(a) === undefined);
export {};
