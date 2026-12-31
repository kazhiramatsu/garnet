// A number that is not there, handed on to what only counts with it and to what looks at it.
const m = new Map<string, number>([["a", 6]]);
const absent: Record<string, number> = { a: 5 };
function counted(n: number): number { return (n & 3) + n * 2; }
function looked(n: number): string { return `${n} ${n === undefined}`; }
function through(n: number, k: number): number { return counted(n) + counted(k); }
function half(n: number, k: number): string { return `${counted(n)} ${looked(k)}`; }
console.log(1, through(absent.a, absent.b), half(absent.b, absent.b), half(absent.a, absent.a));
// a result that is only counted with, one that is looked at by one of its callers, one by none
function count(k: string): number { return m.get(k)!; }
function found(k: string): number { const n = absent[k]; return n; }
function named(k: string): number { if (k === "a") return absent.a; return absent.b; }
function dropped(): number { return absent.b; }
dropped();
console.log(2, count("a") + 1, count("b") + 1, found("a") * 2, found("b") * 2, found("b") > 1, named("a") | 0, named("b") | 0);
console.log(3, named("b"), named("b") === undefined, [named("b")], named("a"));
let kept = found("b") - 1;
if (count("b")) kept = 7;
console.log(4, kept, count("b") ? 1 : 2, count("b") === 0, count("a") === 6, -count("b"));
// one that calls itself, two that call each other
function down(n: number, by: number): number { return n <= 0 ? by : down(n - 1, by); }
function up(n: number, by: number): number { return n <= 0 ? by * 1 : up(n - 1, by); }
function even(n: number, v: number): number { return n === 0 ? v : odd(n - 1, v); }
function odd(n: number, v: number): number { return n === 0 ? v : even(n - 1, v); }
console.log(5, down(3, absent.b), up(3, absent.b), even(4, absent.b), odd(4, absent.b) + 1);
// the list of what it is given, a list that is handed over, a rest parameter
function listed(n: number): string { return String(arguments[0]) + (n - 1); }
function rest(n: number, ...more: number[]): string { return `${n - 1} ${more}|${more[0]}`; }
const two: [number, number] = [absent.b, absent.a];
console.log(6, listed(absent.b), rest(absent.b, absent.b), through(...two), rest(...two));
// functions that are values too
console.log(7, [absent.b, 1].map(counted), [absent.b].map(looked), [1].map(() => counted(absent.b)), ["b"].map(count), ["b"].map(named));
class Holder {
  n: number;
  constructor(n: number) { this.n = n; }
  plus(n: number): number { return this.n + n; }
  give(): number { return this.n; }
  put(n: number): this { this.n = n; return this; }
}
const h = new Holder(absent.b);
console.log(8, h.n, h.plus(1), h.give(), h.give() + 1, h.put(1).plus(absent.b), h.put(absent.b).give(), new Holder(1).plus(1));
// booleans that are not there
const flags = new Map<string, boolean>([["t", true], ["f", false]]);
function flag(k: string): boolean { return flags.get(k)!; }
function asked(on: boolean): number { return on ? 1 : 2; }
function toldOf(on: boolean): string { return String(on); }
console.log(9, asked(flag("t")), asked(flag("f")), asked(flag("none")), toldOf(flag("t")), toldOf(flag("none")), flag("t") && !flag("none"));
function truth(k: string): boolean { if (k === "") return true; return flag(k); }
console.log(10, truth("") ? 1 : 2, truth("t") ? 1 : 2, truth("none") ? 1 : 2);
function* walk(n: number): Generator<number> { yield n - 1; return n; }
async function later(n: number): Promise<number> { await null; return n; }
const w = walk(absent.b);
console.log(11, w.next(), w.next());
later(absent.b).then((v) => console.log(12, v));
