// Observe metadata on fresh closures before and after their first prototype read.
function describe(fn: Function): string {
  return [fn.name, fn.length, Object.prototype.hasOwnProperty.call(fn, "prototype")].join("/");
}
function make(offset: number) {
  function café(this: { base: number }, x: number, y = 5) {
    return this.base + offset + x + y;
  }
  function* sequence(x: number) { yield offset + x; }
  async function later(x: number) { return offset + x; }
  async function* stream(x: number) { yield offset + x; }
  const add = (x: number) => offset + x;
  return { café, sequence, later, stream, add };
}
const a = make(3), b = make(9);
console.log(describe(a.café), describe(a.add), describe(a.sequence), describe(a.later), describe(a.stream));
console.log(a.café.call({ base: 7 }, 2), b.add(2), a.sequence(4).next().value);
console.log(a.café.prototype.constructor === a.café, a.café.prototype !== b.café.prototype);
console.log([1, 2, 3].map(x => a.add(x)).join(","));
