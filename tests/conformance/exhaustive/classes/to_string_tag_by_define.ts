// Object.defineProperty(C.prototype, Symbol.toStringTag, ...) gives the class a name to print and changes none of its methods.
class Cell { n = 1; #m = 2; get() { return this.n + this.#m; } twice() { return this.get() * 2; } }
Object.defineProperty(Cell.prototype, Symbol.toStringTag, { value: "Kell", writable: false, enumerable: false, configurable: true });
class Sub extends Cell { get() { return super.get() + 10; } }
const c = new Cell(), s = new Sub();
console.log(String(c), Object.prototype.toString.call(s), c.twice(), s.twice(), (c as any)[Symbol.toStringTag], Object.keys(c).join());
Object.defineProperty(Sub.prototype, Symbol.toStringTag, { get() { return "S" + this.n; } });
s.n = 5; console.log(String(s), s.twice(), String(c));
Object.defineProperty(Cell.prototype, "twice", { value() { return -1; } });
console.log(c.twice(), s.twice());
Object.defineProperty(Cell.prototype, "get", { value() { return 7; }, configurable: true });
console.log(c.get(), s.get(), new Sub().twice());
export {};
