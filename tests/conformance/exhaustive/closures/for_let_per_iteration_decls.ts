// A `for (let ...)` head's bindings a closure captures are one per iteration, whatever the head declares (Session 371,
// test262 language/statements/for/scope-*): two declarations (`let i = 0, n = 3`), a pattern, a string or an object
// value (the copy between iterations took it for a number: NaN), the test and increment positions, and a closure an
// initializer made, which keeps the first environment.
const fns: (() => number)[] = [];
for (let i = 0, n = 3; i < n; i++) fns.push(() => i);
console.log(fns.map((f) => f()).join());
const pairs: (() => string)[] = [];
for (let [a, b] = [0, "x"]; a < 2; a++) pairs.push(() => a + b);
console.log(pairs.map((f) => f()).join());
const strs: (() => string)[] = [];
for (let s = "a"; s.length < 4; s += "a") strs.push(() => s);
console.log(strs.map((f) => f()).join());
const objs: (() => number)[] = [];
for (let o = { n: 1 }; o.n < 4; o = { n: o.n + 1 }) objs.push(() => o.n);
console.log(objs.map((f) => f()).join());
let probeBefore: () => string = () => "", probeTest: () => string = () => "", probeIncr: () => string = () => "", probeBody: () => string = () => "";
let run = true;
for (let x = "outside", _ = (probeBefore = () => x); run && ((x = "inside"), (probeTest = () => x)); probeIncr = () => x) {
  probeBody = () => x;
  run = false;
}
console.log(probeBefore(), probeTest(), probeBody(), probeIncr());
