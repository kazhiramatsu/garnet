// Symbol.hasInstance put on a class, a function or a built-in constructor after it was made: instanceof asks for it.
class A { x = 1; }
class B { y = 1; static [Symbol.hasInstance](v: any): boolean { return v === 1; } }
Object.defineProperty(A, Symbol.hasInstance, { value: (v: any) => typeof v === "string" });
const isA = (v: unknown): boolean => v instanceof A;
console.log(isA("s"), isA(new A()), isA(3), (1 as any) instanceof B, (2 as any) instanceof B);
function F(this: any) { this.a = 1; }
Object.defineProperty(F, Symbol.hasInstance, { value: () => true });
console.log(({} as any) instanceof (F as any), (5 as any) instanceof (F as any));
class S extends A {} console.log(("t" as any) instanceof S, (new S() as any) instanceof S);
Object.defineProperty(Map, Symbol.hasInstance, { value: (v: any) => v === 7, configurable: true }); console.log((7 as any) instanceof Map, (new Map() as any) instanceof Map, (new Date() as any) instanceof Date, (new TypeError("") as any) instanceof Error, ([] as any) instanceof Array, ({} as any) instanceof Object, (new Uint8Array(1) as any) instanceof Uint8Array, (Promise.resolve() as any) instanceof Promise, ((() => 1) as any) instanceof Function, (/x/ as any) instanceof RegExp, (1 as any) instanceof Number);
const h = Symbol.hasInstance; class C {} Reflect.defineProperty(C, h, { value: () => false }); console.log((new C() as any) instanceof C);
try { console.log((1 as any) instanceof ({} as any)); } catch (e) { console.log(String(e).split(":")[0]); }
export {};
