// A number property that the object does not have although its type does: behind a cast, a type guard, a generic result, a Proxy,
// an object made by Object.create or Object.assign.
interface Base { kind: string }
interface Leaf extends Base { size: number; inner: { depth: number } }
interface Opt { size?: number; name: string }
const say = (label: string, x: unknown): void => console.log(label, typeof x, String(x));
const literal = {} as { size: number };
say("literal", literal.size); console.log(literal.size === undefined, literal.size ?? 7);
const base: Base = { kind: "b" };
const down = base as Leaf;
say("down", down.size);
const part: Partial<Leaf> = { kind: "p" };
say("partial", (part as Leaf).size);
const opt: Opt = { name: "o" };
say("required", (opt as Required<Opt>).size);
function isLeaf(x: Base): x is Leaf { return x.kind === "b"; }
if (isLeaf(base)) say("predicate", base.size);
function load<T>(): T { return {} as T; }
say("generic", load<{ size: number }>().size);
const g: { size: number } = load();
say("contextual", g.size);
function unknownly(x: unknown): number { return (x as { size: number }).size; }
say("unknown", unknownly({}));
const list = [{ size: 1 }, {}] as { size: number }[];
let total = 0; for (const e of list) { say("list", e.size); total += e.size; } console.log(total);
const deep = { inner: {} } as { inner: { depth: number } };
say("nested", deep.inner.depth);
class Point { x = 1; y = 2; }
const point = new Proxy(new Point(), { get: (t, k) => (k === "x" ? undefined : Reflect.get(t, k)) });
say("proxied class", point.x); say("proxied class", point.y); console.log(point.x === undefined);
const pick = { size: undefined, kind: "k" } as unknown as Leaf;
say("given", pick.size);
const made = Object.create(Point.prototype) as Point;
say("created", made.x); console.log(made.x ?? 9, made instanceof Point);
const copy = Object.assign({}, { kind: "c" }) as Leaf;
say("assigned", copy.size);
const m = new Map<string, { size: number }>([["a", {} as { size: number }]]);
say("map", m.get("a")!.size);
const settings = {} as { port: number; host: string }; settings.host = "h";
console.log(settings.port || 80, settings.port === undefined ? "none" : settings.port.toFixed(1));
settings.port = 5; say("later", settings.port);
function width(o: { size: number }): number { return o.size; }
say("through", width({} as { size: number })); say("through", width(down));
const behind = (x: any): any => x;
const view = behind({}) as Uint8Array; console.log(typeof view.byteOffset, String(view.byteOffset), view.BYTES_PER_ELEMENT === undefined);
const call = behind({}) as (x: number) => number; console.log(typeof call.length, String(call.length));
const tag = Symbol("tag"); const tagged = {} as { [tag]: number }; console.log(typeof tagged[tag], tagged[tag] ?? 6);
export {};
