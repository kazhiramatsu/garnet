// @ts-nocheck
// A function declaration's binding is mutable: a lazily redefined function, an assignment from outside, a destructuring
// or `for..of` target, in a block, a generator, an async function, a constructor. The program is unchecked (TypeScript
// refuses the assignment, 2630, in checked code): the declaration is a hoisted `var f = function () {}` to the exporter
// (exporter/fn_rebind_rewrite.ts), so a call before the declaration's position, the name and the length are a
// declaration's. A name shadowed by a parameter is not the declaration's.
console.log(lazy(), lazy(), lazy.name, typeof lazy);
function lazy() { const v = 40 + 2; lazy = function () { return "cached " + v; }; return "first " + v; }
let count = 0;
function counter(a, b) { count++; return a + b; }
console.log(counter.name, counter.length, counter(1, 2));
counter = (x) => x * 10;
console.log(counter(3), count);
function shadow() { return "kept"; }
function inner(shadow) { shadow = 1; return shadow; }
console.log(inner(0), shadow());
{
  function blockFn() { return "block"; }
  console.log(blockFn());
  blockFn = () => "rebound in block";
  console.log(blockFn());
}
function* gen() { yield 1; }
const g0 = gen;
gen = function* () { yield 2; };
console.log([...g0()].join(), [...gen()].join());
async function af() { return 1; }
af = async () => 2;
af().then((v) => console.log("async", v));
const log = [];
function target() { log.push("target"); return target = { set q(v) { log.push("set " + v); } }; }
[target().q] = [7];
console.log(log.join(), typeof target);
const arr = [];
function viaFor() {}
for (viaFor of ["x", "y"]) arr.push(viaFor);
console.log(arr.join(), viaFor);
function obj() {}
({ obj } = { obj: 5 });
console.log(obj);
function Ctor(x) { this.x = x; }
const C0 = Ctor;
Ctor = function (x) { this.x = x * 2; };
console.log(new C0(1).x, new Ctor(1).x, new Ctor(2) instanceof Ctor);
function inc() { return 1; }
inc += "!";
console.log(typeof inc, inc.slice(-1));
