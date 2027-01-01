// @oracle esnext
// `stack` is an own property of every error, an accessor that they share: JSON.stringify(e, Object.getOwnPropertyNames(e)) has it
const e = new Error("x"); const t = new TypeError("y");
console.log(Object.hasOwn(e, "stack"), Object.prototype.hasOwnProperty.call(t, "stack"), "stack" in e, Object.getOwnPropertyNames(e).join(), Object.keys(e).length);
const d = Object.getOwnPropertyDescriptor(e, "stack"); console.log(typeof d, d && d.enumerable, d && d.configurable);
function own(v: unknown): boolean { return typeof v === "object" && v !== null && Object.hasOwn(v, "stack"); }
console.log(own(e), own(t), own({}), own({ stack: 1 }));
class Mine extends Error { } console.log(own(new Mine("z")), Reflect.ownKeys(new Mine("z")).join());
delete (e as { stack?: string }).stack; console.log(own(e), typeof e.stack);
t.stack = "set"; console.log(own(t), t.stack, Object.keys(t).length);
try { (null as any).x; } catch (x) { console.log(own(x)); }
export {};
class Named extends Error { extra = 1; constructor(m: string) { super(m, { cause: "why" }); this.name = "Named"; } }
const n = new Named("n"); console.log(Reflect.ownKeys(n).sort().join(), Object.keys(n).join(), Object.prototype.propertyIsEnumerable.call(n, "stack"), (Error as any).isError(n), (Error as any).isError(new Mine("k")), (Error as any).isError({ stack: 1 }), (Error as any).isError(Object.create(n)));
console.log(Object.keys(JSON.parse(JSON.stringify(n, Object.getOwnPropertyNames(n)))).sort().join(), JSON.stringify(n), JSON.stringify({ ...n }));
class HasStack extends Error { stack = "mine"; } const h = new HasStack("h"); console.log(h.stack, Object.hasOwn(h, "stack"), Object.keys(h).join());
const o: { stack?: string } = {}; (Error as any).captureStackTrace(o); console.log(typeof o.stack, Object.keys(o).length, Reflect.ownKeys(o).join(), "get" in Object.getOwnPropertyDescriptor(o, "stack")!);
const d2 = Object.getOwnPropertyDescriptor(n, "stack")!, d3 = Object.getOwnPropertyDescriptor(new RangeError("r"), "stack")!; console.log(d2.get === d3.get, typeof d2.set, "value" in d2, "stack" in Error.prototype);
const c = Object.create(n); c.stack = "on the parent"; console.log(Object.hasOwn(c, "stack"), c.stack, n.stack);
n.stack = undefined; console.log(n.stack, "stack" in n); const agg = new AggregateError([new Error("i")], "agg"); console.log(Reflect.ownKeys(agg).join());
const sc = structuredClone(new TypeError("cloned")); console.log(sc instanceof TypeError, sc.message, Reflect.ownKeys(sc).join(), typeof sc.stack);
for (const k in n) console.log("in", k);
let msg = ""; try { Object.freeze(t); t.message = "q"; } catch (x) { msg = (x as Error).message; } console.log(msg, t.message);
