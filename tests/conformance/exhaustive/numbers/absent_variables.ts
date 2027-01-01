// A variable typed number that is read before anything was stored into it: after a loop that did not run, a switch without a case,
// a try that threw.
const show = (x: unknown): string => `${typeof x} ${String(x)}`;
const num = (n: number): number => n;
const fail = (): never => { throw new Error("none"); };
class Holder { n: number; constructor(n: number) { this.n = n; } take(v: number): string { return show(v); } static take(v: number): string { return show(v); } }
class Child extends Holder { m = 1; }
interface Taker { take(v: number): string } class Other implements Taker { take(v: number): string { return String(v + 1); } }
let outside: number = 0; const look = (): string => show(outside);
function identity(x: number): number { return x; }
function uses(v: number): void { const ts: Taker[] = [new Holder(1), new Other()]; outside = v;
  console.log(show(v), Holder.take(v), ts[num(0)].take(v), show(new Child(v).n), look(), show(identity(v)), show({ v }.v), show([v][0]), JSON.stringify({ v }), v ?? 7, v === undefined); }
function unset(): void { let v!: number; uses(v); }
function loop(n: number): void { let v!: number; for (let k = 0; k < n; k++) v = k; uses(v); }
function whileLoop(n: number): void { let v!: number; while (n > 0) { v = n; n--; } uses(v); }
function cases(n: number): void { let v!: number; switch (n) { case 1: v = 1; break; case 2: break; case 3: v = 3; default: num(0); } uses(v); }
function caught(throws: boolean): void { let v!: number; try { v = throws ? fail() : 5; } catch { /* none */ } uses(v); }
function branch(n: number): void { let v!: number; if (n > 0) v = n; else if (n < 0) { /* none */ } uses(v); }
function inner(n: number): void { let v!: number; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (n === 0) break outer; if (i === n) { v = j; continue outer; } } } uses(v); }
function early(): void { const g = (): number => v; const first = g(); let w: number = 1; w = first; uses(w); var v = 1; uses(v); }
function both(n: number): void { let v!: number, w!: number; if (n > 0) { v = 1; w = 2; } else w = 3; uses(v); uses(w); }
unset(); for (const n of [0, 1, 2, 3, 4]) { loop(n); whileLoop(n); cases(n); branch(n - 1); inner(n); both(n); } caught(true); caught(false); early();
export {};
