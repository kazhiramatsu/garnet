/// <reference lib="es2022" />
// console.log of an Error, as Node prints one without a stack (garnet's errors have none; the
// oracle gives each error an undefined `stack` to match): `[Name: message]`, the constructor
// worked in when it differs from the name (`Plain [Error]: m`, `MyError: m`), a name that is not a
// string, the own properties after it (`name` and `message` left out when the text shows them),
// `[cause]` and an AggregateError's `[errors]`, a stack the program set, nested errors and depth,
// and console.error's line in order with console.log's.
const bare = <E extends Error>(e: E): E => {
  Object.defineProperty(e, "stack", { value: undefined, writable: true, configurable: true });
  return e;
};
console.log(bare(new ReferenceError("CompressionStream is not defined")));
console.log({ err: bare(new Error("inner")) });
console.log(bare(Object.assign(new Error("with props"), { code: "E1", n: 2 })));
console.log(bare(new RangeError()));
class HttpError extends Error {
  constructor(public status: number, m: string) { super(m); this.name = "HttpError"; }
}
console.log(bare(new HttpError(404, "missing")));
console.log([bare(new TypeError("t"))]);
console.log(bare(new Error("outer", { cause: bare(new Error("why")) })));
const t = bare(new TypeError()) as TypeError & { code?: string };
t.code = "Z_DATA";
Object.defineProperty(t, "cause", { value: bare(Object.assign(new Error("bad"), { errno: -3 })), enumerable: false, configurable: true, writable: true });
console.log(t);
const zlib = bare(new TypeError("Decompression failed")) as TypeError & { code?: string };
zlib.code = "Z_DATA_ERROR";
Object.defineProperty(zlib, "cause", { value: bare(Object.assign(new Error("incorrect header check"), { errno: -3, code: "Z_DATA_ERROR" })), enumerable: false, configurable: true, writable: true });
console.log(zlib);
const n = bare(new Error("named"));
n.name = "Custom";
console.log(n);
console.log(bare(new AggregateError([1, bare(new Error("e"))], "agg")));
class Plain extends Error {}
console.log(bare(new Plain("plain")));
class MyError extends Error {}
console.log(bare(new MyError("mine")));
class Odd extends TypeError {}
console.log(bare(new Odd("odd")));
const own = bare(new Error("own cause"));
(own as { cause?: unknown }).cause = 5;
console.log(own);
const nm = bare(new Error("x"));
(nm as { name: unknown }).name = 42;
console.log(nm);
const nul = bare(new Error("y"));
(nul as { name: unknown }).name = null;
console.log(nul);
console.log(bare(new Error("")));
const noname = bare(new Error("z"));
noname.name = "";
console.log(noname);
const msgProp = bare(new Error("first"));
Object.assign(msgProp, { message: "changed" });
console.log(msgProp);
const st = new Error("with stack");
st.stack = "custom stack text";
console.log(st);
const framed = new Error("framed");
framed.stack = "Error: framed\n    at main (app.ts:1:1)";
console.log(framed, { framed });
const objStack = new Error("obj stack");
(objStack as { stack: unknown }).stack = { frames: 2 };
console.log(objStack);
// depth: an error with properties is [Name] past two levels, one without them stays whole
const deep = bare(new Error("deep"));
const deepKeyed = bare(Object.assign(new Error("deep2"), { k: 1 }));
console.log({ a: { b: { c: deep } } }, { a: { b: { c: deepKeyed } } });
// a cause chain
const root = bare(new Error("root"));
const mid = bare(new Error("mid", { cause: root }));
console.log(bare(new Error("top", { cause: mid })));
console.log(bare(new Error("long message ".repeat(8).trim(), { cause: bare(new Error("a cause with a long message too")) })));
console.error(bare(new Error("to stderr")));
console.log("after stderr");
console.log("%s|%o", "fmt", 1);
