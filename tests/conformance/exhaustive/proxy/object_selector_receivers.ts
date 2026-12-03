// One named read site sees a function, an object with a function prototype,
// and a callable proxy. Weak collections also accept the function as a key.
function readScore(value: any): number { return value.score; }
function callable(n: number): number { return n + 1; }
const fn: any = callable;
fn.score = 7;
const derived = Object.create(fn);
const proxy: any = new Proxy(fn, {});
const weak = new WeakMap<object, number>();
weak.set(fn, 11);
weak.set(derived, 13);
console.log(readScore(fn), readScore(derived), readScore(proxy), proxy(2));
derived.score = 5;
console.log(readScore(derived), readScore(fn), weak.get(fn), weak.get(derived));
