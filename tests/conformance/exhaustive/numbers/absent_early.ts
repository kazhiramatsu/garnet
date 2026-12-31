// A number field that is looked at before the constructor gives it a value is undefined there.
class Base {
  constructor() { this.init(); }
  init(): void {}
  tell(): void {}
}
class Given extends Base { n = 5; init(): void { console.log("given", this.n, typeof this.n); } }
class Assigned extends Base {
  n: number;
  constructor() { super(); this.n = 7; }
  init(): void { console.log("assigned", this.n); }
}
class Taken extends Base { constructor(public n: number) { super(); } init(): void { console.log("taken", this.n); } }
class Below extends Given { m = 1; init(): void { super.init(); this.tell(); } tell(): void { console.log("below", this.n, this.m); } }
console.log(new Given().n, new Assigned().n, new Taken(4).n, new Below().m + new Below().n);

class Shown {
  k: number;
  n: number;
  constructor() { this.k = 1; this.show(); this.n = 3; this.show(); }
  show() { console.log("shown", this.n, this.k); }
}
new Shown();
class Handed { n: number; constructor() { look(this); this.n = 3; look(this); } }
function look(h: Handed) { console.log("handed", h.n, h.n === undefined, h.n + 1); }
new Handed();
class Arrow { n!: number; constructor() { const f = () => console.log("arrow", this.n); f(); this.n = 3; f(); } }
new Arrow();
class Itself { n!: number; constructor() { const self = this; console.log("itself", self.n); this.n = 3; console.log(self.n); } }
new Itself();
class Asked { n: number; constructor(ask: (i: Asked) => void) { ask(this); this.n = 3; ask(this); } }
new Asked((i) => console.log("asked", i.n));
class Twice {
  n!: number;
  get twice() { return `${this.n} ${this.n * 2}`; }
  constructor() { console.log("getter", this.twice, this["n"]); this.n = 3; console.log("getter", this.twice); }
}
new Twice();
class Stored { set all(x: number) { console.log("setter", this.n, x); this.n = x; } n!: number; constructor() { this.all = 3; this.n = this.n + 1; } }
console.log(new Stored().n);
class InOrder { a = this.sum("a"); b = 2; c = this.sum("c"); sum(at: string): number { console.log(at, this.a, this.b, this.c); return 1; } }
console.log(new InOrder().c);
class Kept { read = () => this.n; first = this.read(); n = 6; }
const kept = new Kept();
console.log("kept", kept.first, kept.read());
class Computed { n!: number; constructor(key: "n") { console.log("computed", this[key]); this.n = 3; console.log(this[key]); } }
new Computed("n");
class Way { n: number; constructor(go: boolean) { if (go) this.n = 1; else { this.show(); this.n = 2; } this.show(); } show() { console.log("way", this.n); } }
new Way(true); new Way(false);
class Box<T> { size: number; constructor(public item: T) { this.report(); this.size = 1; } report() { console.log("box", this.size, this.item); } }
console.log(new Box("s").size, new Box(2).size);
// what counts with it has NaN
class Counted { n: number; total: number; constructor() { this.total = this.next(); this.n = 3; } next() { return this.n + 1; } }
console.log("counted", new Counted().total, new Counted().next());
const made = [1, 2, 3].map((i) => new Counted().next() * i);
console.log(made.join());
