// a sibling behind a class type answers a getter and a method with a number that is no integer, with a string
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; get w(): number { return this.items.length; } n(): number { return this.items.length; } }
class B extends P { pad: string = "pad"; get w(): number { return 0.5; } n(): number { return 1.5; } }
class C extends P { pad: string = "pad"; get w(): string { return "w"; } n(): string { return "n"; } }
const as: A[] = [new A()]; const ps: P[] = as; ps.push(new B()); ps.push(new C());
for (const a of as) { console.log(a.w, a.w + 1); console.log(a.n(), a.n() + 1); }
