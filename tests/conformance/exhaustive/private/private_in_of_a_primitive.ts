// @oracle esnext
// `#x in v` of a value that is no object is a TypeError that names it.
class T { #a = 1; #m() { return 1; } static #s = 2; static has(v: any) { return #a in v; } static hasM(v: any) { return #m in v; } static hasS(v: any) { return #s in v; } use() { return this.#a + this.#m(); } }
const e = (f: () => unknown) => { try { return f(); } catch (x: any) { return `${x.name}: ${x.message}`; } };
function mk() { return class D { #z = 1; static has(v: any) { return #z in v; } g() { return this.#z; } }; } const D = mk();
for (const v of [1, "str", null, undefined, {}, new T(), T, true, Symbol("x"), () => 1, 5n, [], new D(), new (mk())()]) console.log(e(() => T.has(v)), e(() => T.hasM(v)), e(() => T.hasS(v)), e(() => D.has(v)));
export {};
