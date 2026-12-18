// An array with an iterator of its own (assigned, defined, or declared by an Array subclass): `for..of`, spread and
// destructuring run that iterator, lazily (its side effects interleave with the loop's). The typed loop walked the
// array by index and ignored it, silently (on main before Session 374 as well). Session 374's review.
const log: string[] = [];
const xs = [1, 2, 3];
(xs as any)[Symbol.iterator] = function* () { log.push("y1"); yield 42; log.push("y2"); yield 43; };
for (const x of xs) log.push("x" + x);
console.log(log.join(","), JSON.stringify([...xs]));
const ys: number[] = [7, 8];
Object.defineProperty(ys, Symbol.iterator, { value: function* () { yield 70; }, configurable: true });
const [first] = ys;
let n = 0;
for (const y of ys) n += y;
console.log(first, n, ys.length);
class Evens extends Array<number> {
  *[Symbol.iterator](): IterableIterator<number> { for (let i = 0; i < this.length; i++) if (this[i] % 2 === 0) yield this[i]; }
}
const ev = new Evens();
ev.push(1, 2, 3, 4);
const seen: number[] = [];
for (const v of ev) seen.push(v);
console.log(JSON.stringify(seen), ev.length);
const plain = [5, 6];
let s = 0;
for (const p of plain) s += p;
console.log(s);
