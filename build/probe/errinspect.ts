/// <reference lib="es2022" />
// console.log of an Error as Node prints one without a stack (garnet's errors have none): Node
// gets the same state by giving each error an undefined `stack`.
const bare = <E extends Error>(e: E): E => { Object.defineProperty(e, "stack", { value: undefined, writable: true, configurable: true }); return e; };
console.log(bare(new ReferenceError("CompressionStream is not defined")));
console.log({ err: bare(new Error("inner")) });
console.log(bare(Object.assign(new Error("with props"), { code: "E1", n: 2 })));
console.log(bare(new RangeError()));
class HttpError extends Error { constructor(public status: number, m: string) { super(m); this.name = "HttpError"; } }
console.log(bare(new HttpError(404, "missing")));
console.log([bare(new TypeError("t"))]);
console.log(bare(new Error("outer", { cause: bare(new Error("why")) })));
const t = bare(new TypeError()) as TypeError & { code?: string };
t.code = "Z_DATA";
Object.defineProperty(t, "cause", { value: bare(Object.assign(new Error("bad header"), { errno: -3 })), enumerable: false, configurable: true, writable: true });
console.log(t);
const n = bare(new Error("named")); n.name = "Custom"; console.log(n);
console.log(bare(new AggregateError([1, bare(new Error("e"))], "agg")));
class Plain extends Error {}
console.log(bare(new Plain("plain")));
class MyError extends Error {}
console.log(bare(new MyError("mine")));
class Odd extends TypeError {}
console.log(bare(new Odd("odd")));
const own = bare(new Error("own cause")); (own as { cause?: unknown }).cause = 5; console.log(own);
const nm = bare(new Error("x")); (nm as { name: unknown }).name = 42; console.log(nm);
const nul = bare(new Error("y")); (nul as { name: unknown }).name = null; console.log(nul);
const em = bare(new Error("")); console.log(em);
const noname = bare(new Error("z")); noname.name = ""; console.log(noname);
const st = new Error("with stack"); st.stack = "custom stack text"; console.log(st);
console.error(bare(new Error("to stderr")));
console.log("%s|%o", "fmt", 1);
