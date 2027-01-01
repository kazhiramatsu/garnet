// A number that is none in a variable a closure captures, in a dictionary written by a computed key, in a local of an inlined function.
function note(x: number): void { console.log(x, typeof x); }
const words: any[] = ["3", null, 1, "y"];
function run(p0: number): number { const g2 = (): number => 7 + p0; note(g2()); return 1; }
function grow(p0: number): number { const g3 = (): number => { p0 += 1; return p0; }; note(g3()); note(p0); return 1; }
words.map(run); words.map(grow); words.forEach((w: number) => { const g = () => w + 1; note(g()); });
function key(i: number): string { return ["a", "b", "c"][i]; }
const rec: Record<string, number> = { a: 1, b: 2.5, c: -3 }; const wild: any = { s: "5", a: "2" };
function store(): void { rec.b = wild[key(0)]; } function put(p: number): void { (rec as any)["c"] = p; }
function read(p: number): number { const v: number = (rec[4] | rec[key(1)]); put(v); return rec["b"] - p; }
store(); console.log(read(2), rec, rec.b + 1, rec[key(2)] + 1);
class Box<T> { v: T; constructor(v: T) { this.v = v; } get(): T { return this.v; } set(x: T): this { this.v = x; return this; } }
const numbers: Box<number>[] = [new Box(1), new Box("7") as any, new Box<any>(null)];
for (const b of numbers) { console.log(b.v, b.get(), typeof b.get(), b.v + 1, b.get() + 1); b.set(wild.s); console.log(b.v + 1, b.get()); }
