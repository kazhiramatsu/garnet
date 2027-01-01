// V2: an override with a narrower parameter (method bivariance): a sibling class's instance arrives
class P { id: number = 0; }
class A extends P { items: number[] = [1, 2]; }
class B extends P { items: string = "hello"; }
class Handler { handle(p: P): string { return "p" + p.id; } }
class AHandler extends Handler { handle(a: A): string { return String(a.items[0]); } }
const hs: Handler[] = [new Handler(), new AHandler()];
let out = "";
for (const h of hs) out += h.handle(new A()) + "," + h.handle(new B()) + ";";
console.log(out);
