// A `for..of` over a value of no known iterable type (`any`) closes its iterator on a `break`, a `continue` of an outer
// loop and a `return` (Session 371, test262 language/statements/for-of/iterator-close-via-*): `return()` is called, a
// generator's `finally` runs; an array's loop is unaffected, a loop that runs out closes nothing, and a `return()` that
// answers no object is a TypeError.
const log: string[] = [];
function counter(tag: string, result?: any): any {
  const it: any = {};
  it[Symbol.iterator] = function () {
    let n = 0;
    return { next() { n++; return { done: n > 3, value: n }; }, return() { log.push(tag); return result === undefined ? {} : result; } };
  };
  return it;
}
for (const x of counter("break")) { if (x === 2) break; }
outer: for (const a of counter("outer")) { for (const b of counter("inner")) { if (b === 1) continue outer; } }
function first(src: any): any { for (const x of src) return x; return undefined; }
console.log(first(counter("return")));
for (const x of counter("runs out")) { }
for (const x of counter("continue")) { continue; }
block: { for (const x of counter("labeled block")) { break block; } }
try { for (const x of counter("not an object", 0)) { break; } } catch (e: any) { log.push(e.constructor.name); }
function* gen(): Generator<number> { try { yield 1; yield 2; } finally { log.push("generator finally"); } }
const g: any = gen();
for (const x of g) { break; }
const arr: any = [1, 2, 3];
let sum = 0;
for (const x of arr) { if (x === 3) break; sum += x; }
console.log(log.join(", "), sum);
