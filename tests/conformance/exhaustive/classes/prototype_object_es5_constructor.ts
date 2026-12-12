// T20: an ES5 constructor function whose `prototype` is a class's prototype: its instances are plain objects
// behind the class's methods. No Object.create, no setPrototypeOf, no call/apply/bind, no method read as a value.
class P {
  items: number[] = [1, 2, 3];
  count(): number { let n = 0; for (let i = 0; i < 1; i++) n += this.items.length; return n; }
}
interface Countable { count(): number; }
function Old(this: object): void {}
Old.prototype = P.prototype;
function attempt(f: () => unknown): string {
  try { return String(f()); } catch (e) { return (e as Error).constructor.name; }
}
const made: unknown = new (Old as unknown as new () => object)();
console.log(new P().count(), attempt(() => (made as Countable).count()));
