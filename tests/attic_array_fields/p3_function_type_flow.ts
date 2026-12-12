// P3 (before this change): a B typed as A through a function type; the classes' layouts differ
class A { items: number[] = [1, 2]; }
class B { extra: number[] = [9, 9, 9]; items: number[] = [5]; }
const mk: () => A = (): B => new B();
const take: (x: B) => number = (a: A): number => { let n = 0; for (let i = 0; i < 1; i++) n += a.items.length; return n; };
console.log(new A().items.length, mk().items.length, take(new B()));
