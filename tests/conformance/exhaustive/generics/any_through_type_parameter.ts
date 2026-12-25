// @oracle esnext
// A value of no known type behind a type parameter that a caller makes a class: no instance.
class A { items: number[] = [1, 2]; n = 1; count(): number { return this.items.length + this.n; } }
class B2 { items: number[] = [1, 2]; n = 1; count(): number { return this.items.length + this.n; } }
class C3 { tag = "t"; size = 4; }
function attempt(f: () => unknown): string { try { return String(f()); } catch (e) { return (e as Error).constructor.name; } }
function load<T>(text: string): T { return JSON.parse(text) as T; }
function direct<T>(text: string): T { return JSON.parse(text); }
function outer<U>(text: string): U[] { return load<U[]>(text); }
class Store<T> { constructor(private text: string) {} get(): T { return JSON.parse(this.text) as T; } }
const a = load<A>('{"pad":"some long string of text","items":[7,8,9]}');
console.log(attempt(() => a.items.length), attempt(() => a.count()), a instanceof A, new A().count());
const b = direct<B2>('{"pad":1,"pad2":2,"items":[7]}');
console.log(attempt(() => b.items.length), attempt(() => b.count()), new B2().count());
console.log(attempt(() => outer<C3>('[{"size":9,"x":1,"tag":"q"}]')[0].tag), new C3().size);
console.log(attempt(() => new Store<C3>('{"size":9,"x":1,"tag":"z"}').get().tag));
