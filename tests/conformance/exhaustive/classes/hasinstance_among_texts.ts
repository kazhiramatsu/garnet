// The name among the texts of a program gives no class a Symbol.hasInstance.
class Base { x = 1; } class A extends Base { y = 2; }
const names = new Map<string, number>([["hasInstance", 1], ["iterator", 2]]);
const { hasInstance } = { hasInstance: names.get("hasInstance") };
const is = (v: unknown): boolean => v instanceof A;
console.log(hasInstance, is(new A()), is(new Base()), is(3), new A() instanceof Base);
export {};
