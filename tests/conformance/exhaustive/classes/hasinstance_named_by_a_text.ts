// The symbol named by a text: it is one where Symbol is read by a key that the program makes.
class A { x = 1; }
const key = (s: string): symbol => (Symbol as any)[s];
Object.defineProperty(A, key("hasInstance"), { value: (v: any) => v === 5 });
console.log((5 as any) instanceof A, (new A() as any) instanceof A);
export {};
