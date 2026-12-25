// @oracle esnext
// A field redefined by Object.defineProperty and its relatives in a program with no other route to a foreign receiver.
class P { items: number[] = [1, 2, 3]; n = 1; count(): number { return this.items.length + this.n; } }
interface Has { items: number[] }
function c(p: P): string { try { return p.items.length + " " + p.count() + " " + p.n; } catch (e) { return (e as Error).constructor.name; } }
const a = new P(); Object.defineProperty(a, "items", { value: [1] }); console.log(c(a));
const b = new P(); const h: Has = b; Object.defineProperty(h, "items", { get: () => "four" }); console.log(c(b));
const d = new P(); Object.defineProperties(d, { n: { value: 7, writable: false } }); console.log(c(d)); try { d.n = 8; } catch (e) { console.log((e as Error).constructor.name); }
const f = new P(); const desc = { get: (): number => 42 }; Reflect.defineProperty(f, "n", desc); console.log(c(f), c(new P()));
const def = Object.defineProperty; const g = new P(); def(g, "n", { get: () => 3 }); console.log(c(g));
