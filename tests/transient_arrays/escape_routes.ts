// Every route by which an array made in a function outlives it. Each scenario hands the array over, the frame returns,
// `churn` makes and drops arrays of the same sizes with other contents, and the array is read again.
let sink = 0;
function churnOnce(i: number): number {
  const a = [i, -1]; const b = [i, -2, -3]; const c = [i, -4, -5, -6, -7]; const d: number[] = [];
  for (let k = 0; k < 12; k++) d.push(-k);
  return a[1]! + b[2]! + c[4]! + d.length;
}
function churn(): void { for (let i = 0; i < 40; i++) sink += churnOnce(i); }
const log: string[] = [];
function check(name: string, get: () => unknown): void { churn(); log.push(name + "=" + JSON.stringify(get())); }

type Holder = { list?: number[]; nested?: { list: number[] }; [k: string]: unknown };
class Owner {
  static shared: number[] = [];
  items: number[];
  #secret: number[] = [];
  lazy: number[] | undefined;
  constructor(items: number[], public tail: number[] = [9, 9]) { this.items = items; }
  set secret(v: number[]) { this.#secret = v; }
  get secret(): number[] { return this.#secret; }
  get fresh(): number[] { return [5, 6]; }
  make(i: number): number[] { return [i, i + 1]; }
  makeVia(i: number): number[] { const r = this.make(i); r.push(i + 2); return r; }
  chain(v: number[]): this { this.lazy = v; return this; }
}

// fields, elements, globals, collections, closures
function toField(h: Holder): void { const a = [1, 2]; h.list = a; }
function toNested(h: Holder): void { h.nested = { list: [3, 4, 5] }; }
function toComputed(h: Holder, k: string): void { const a = [6, 7]; h[k] = a; }
function toElement(o: number[][]): void { const a = [8, 9]; o[2] = a; }
function toPush(o: number[][]): number { const a = [10, 11]; return o.push(a); }
function toUnshift(o: number[][]): void { const a = [12, 13]; o.unshift(a); }
function toSplice(o: number[][]): void { const a = [14, 15]; o.splice(1, 0, a); }
function toFill(n: number): number[][] { const a = [16, 17]; return new Array<number[]>(n).fill(a); }
function toMap(m: Map<string, number[]>): void { const a = [18, 19]; m.set("k", a); }
function toMapKey(m: Map<number[], string>): void { const a = [20, 21]; m.set(a, "key"); }
function toSet(s: Set<number[]>): void { const a = [22, 23]; s.add(a); }
function toWeak(w: WeakMap<object, number[]>, k: object): void { const a = [24, 25]; w.set(k, a); }
function toClosure(): () => number[] { const a = [26, 27]; return () => a; }
function toNestedClosure(): () => () => number[] { const a = [28, 29]; return () => { const f = () => a; return f; }; }
function toStatic(): void { const a = [30, 31]; Owner.shared = a; }
function toCtor(): Owner { const a = [32, 33]; const b = [34, 35, 36]; return new Owner(a, b); }
function toPrivate(o: Owner): void { const a = [37, 38]; o.secret = a; }
function toThisChain(o: Owner): Owner { const a = [39, 40]; return o.chain(a); }
function toAssign(h: Holder): void { const a = [41, 42]; Object.assign(h, { list: a }); }
function toDefine(h: Holder): void { const a = [43, 44]; Object.defineProperty(h, "d", { value: a, enumerable: true }); }
function toReflect(h: Holder): void { const a = [45, 46]; Reflect.set(h, "r", a); }
function toEntries(): Record<string, number[]> { const a = [47, 48]; return Object.fromEntries([["e", a]]); }
function toLiteral(): { x: number[]; y: number[] } { const x = [49, 50]; const y = [51, 52, 53]; return { x, y }; }
function toArrayLiteral(): number[][] { const x = [54, 55]; return [x, [56, 57]]; }
function toSpreadLiteral(): number[][] { const x = [[58, 59], [60, 61]]; return [...x, [62]]; }
function toConditional(c: boolean): { v: number[] } { const x = c ? [63, 64] : [65, 66]; return { v: x }; }
function toLogical(v: number[] | undefined): { v: number[] } { const x = v ?? [67, 68]; return { v: x }; }
let g1: number[] | undefined;
function toGlobal(): number { const a = [69, 70]; g1 = a; return a.length; }
function toDefault(a: number[] = [71, 72]): { v: number[] } { return { v: a }; }
function toDestructured(): { v: number[] } { const [p = [73, 74]] = [] as number[][]; return { v: p }; }

function fields(): void {
  const h: Holder = {};
  toField(h); check("field", () => h.list);
  toNested(h); check("nested", () => h.nested);
  toComputed(h, "k" + (sink > 1e9 ? "x" : "y")); check("computed", () => h["ky"]);
  const o: number[][] = [];
  toElement(o); check("element", () => o[2]);
  toPush(o); check("push", () => o[3]);
  toUnshift(o); check("unshift", () => o[0]);
  toSplice(o); check("splice", () => o[1]);
  const fl = toFill(3); check("fill", () => fl);
  const m = new Map<string, number[]>(); toMap(m); check("map", () => m.get("k"));
  const mk = new Map<number[], string>(); toMapKey(mk); check("mapkey", () => [...mk.keys()]);
  const st = new Set<number[]>(); toSet(st); check("set", () => [...st]);
  const w = new WeakMap<object, number[]>(); toWeak(w, h); check("weak", () => w.get(h));
  const c1 = toClosure(); check("closure", () => c1());
  const c2 = toNestedClosure(); check("closure2", () => c2()());
  toStatic(); check("static", () => Owner.shared);
  const ow = toCtor(); check("ctor", () => [ow.items, ow.tail]);
  toPrivate(ow); check("private", () => ow.secret);
  toThisChain(ow); check("chain", () => ow.lazy);
  toAssign(h); check("assign", () => h.list);
  toDefine(h); check("define", () => (h as any).d);
  toReflect(h); check("reflect", () => h["r"]);
  const e = toEntries(); check("entries", () => e);
  const l = toLiteral(); check("literal", () => l);
  const al = toArrayLiteral(); check("arrayliteral", () => al);
  const sl = toSpreadLiteral(); check("spreadliteral", () => sl);
  const cd = toConditional(sink !== 0.5); check("conditional", () => cd);
  const lg = toLogical(undefined); check("logical", () => lg);
  toGlobal(); check("global", () => g1);
  const df = toDefault(); check("default", () => df);
  const ds = toDestructured(); check("destructured", () => ds);
}

// calls: the callee stores it, returns it, calls back with it
function keeper(store: number[][], a: number[]): void { store.push(a); }
function through(a: number[]): number[] { return a; }
function maybe(a: number[], b: boolean): number[] | undefined { if (b) return a; return undefined; }
function deep(n: number, a: number[], store: number[][]): void { if (n === 0) store.push(a); else deep(n - 1, a, store); }
function viaCallback(f: (a: number[]) => void): void { const a = [80, 81]; f(a); }
function viaMethod(o: { take(a: number[]): void }): void { const a = [82, 83]; o.take(a); }
function viaAny(o: any): void { const a = [84, 85]; o.take(a); }
function viaComputed(o: any, k: string): void { const a = [86, 87]; o[k](a); }
function viaApply(f: (a: number[]) => void): void { const a = [88, 89]; f.apply(null, [a]); f.call(null, [90, 91]); }
function viaBind(f: (a: number[]) => void): () => void { const a = [92, 93]; return f.bind(null, a); }
function viaSpread(f: (...a: number[][]) => void): void { const a = [94, 95]; const args = [a, [96, 97]]; f(...args); }
function viaArguments(_a?: number[]): IArguments { return arguments; }
function viaRest(...r: number[][]): number[][] { return r; }
function calls(): void {
  const store: number[][] = [];
  { const a = [75, 76]; keeper(store, a); }
  (() => { const a = [77, 78]; keeper(store, through(a)); })();
  (() => { const a = [79, 80]; const b = maybe(a, sink !== 0.5); if (b) store.push(b); })();
  (() => { const a = [98, 99]; deep(20, a, store); })();
  check("calls", () => store);
  const got: number[][] = [];
  viaCallback(a => { got.push(a); });
  viaMethod({ take(a) { got.push(a); } });
  viaAny({ take(a: number[]) { got.push(a); } });
  viaComputed({ t1(a: number[]) { got.push(a); } }, "t" + 1);
  viaApply(a => { got.push(a); });
  viaBind(a => { got.push(a); })();
  viaSpread((...a) => { got.push(...a); });
  check("callbacks", () => got);
  const ar = (() => { const a = [100, 101]; return viaArguments(a); })();
  check("arguments", () => ar[0]);
  const rr = (() => { const a = [102, 103]; return viaRest(a, [104, 105]); })();
  check("rest", () => rr);
}

// methods whose result is an array: by the class, by an interface, by a computed key, through `call`, an accessor
interface Maker { make(i: number): number[]; }
class Other implements Maker { constructor(private base: number) {} make(i: number): number[] { const r = [this.base, i]; return r; } }
class Sub extends Owner { override make(i: number): number[] { const r = super.make(i); r.push(1000); return r; } }
function methods(): void {
  const all: number[][] = [];
  const ms: Maker[] = [new Owner([1]), new Other(7), new Sub([2]), { make: i => [i, i, i] }];
  for (const m of ms) { const r = m.make(5); all.push(r); }
  const o = new Sub([3]);
  all.push(o.makeVia(9), o.fresh, (o as any)["make"](11), Owner.prototype.make.call(o, 12));
  const bound = o.make.bind(o); all.push(bound(13));
  const loose = (o as any).make as (i: number) => number[]; all.push(loose.call(o, 14));
  check("methods", () => all);
  const kept = ms.map(m => m.make(6)); check("methodsmap", () => kept);
  const byName = (["make", "makeVia"] as const).map(k => o[k](15)); check("bykey", () => byName);
}

// exceptions and finally
function thrower(i: number): number[] { const a = [i, 110]; if (i % 2 === 0) throw a; return a; }
function catches(i: number): number[] { try { return thrower(i); } catch (e) { const c = [i, 111]; return (e as number[]).concat(c); } }
function throwsObject(): void { const a = [112, 113]; throw { a }; }
function finallyReturns(i: number): number[] { const a = [i, 114]; try { if (i === 1) return a; a.push(115); } finally { sink += a.length; churn(); } return a; }
function finallyOverrides(): number[] { const a = [116]; const b = [117, 118]; try { return a; } finally { a.push(119); if (sink !== 0.5) return b; } }
function finallyKeeps(o: number[][]): number { const a = [120, 121]; try { return a.length; } finally { churn(); o.push(a); } }
function nestedTry(): number[] {
  let r = [122];
  for (let i = 0; i < 3; i++) {
    const t = [i, 123];
    try { try { if (i === 1) throw t; r = t; } finally { sink += t[0]!; } } catch (e) { r = e as number[]; continue; }
    if (i === 2) break;
  }
  return r;
}
function rethrow(): number[] { const a = [124, 125]; try { try { throw a; } catch (e) { churn(); throw e; } } catch (e) { return e as number[]; } }
function exceptions(): void {
  const o: unknown[] = [];
  for (let i = 0; i < 4; i++) { o.push(catches(i)); }
  try { throwsObject(); } catch (e) { o.push(e); }
  o.push(finallyReturns(0), finallyReturns(1), finallyOverrides());
  const k: number[][] = []; o.push(finallyKeeps(k), k, nestedTry(), rethrow());
  check("exceptions", () => o);
}

// the runtime hands the array on: a callback's third argument, iterators, a getter for a hole, species, spreadable
function runtimeRoutes(): void {
  const got: unknown[] = [];
  (() => { const a = [130, 131]; a.forEach((_x, i, self) => { if (i === 0) got.push(self); }); })();
  (() => { const a = [132, 133]; const m = a.map((_x, _i, self) => self); got.push(m); })();
  (() => { const a = [134, 135]; got.push(a.filter(function (this: unknown, _x) { if (arguments[1] === 0) got.push(arguments[2]); return true; })); })();
  (() => { const a = [136, 137]; got.push(a.reduce((p: unknown[], _x, _i, self) => { p.push(self); return p; }, [])); })();
  (() => { const a = [138, 139]; const it = a.values(); it.next(); got.push([...it]); })();
  let it2: IterableIterator<number>;
  (() => { const a = [140, 141, 142]; it2 = a[Symbol.iterator](); it2.next(); })();
  churn(); got.push([...it2!]);
  let it3: IterableIterator<[number, number]>;
  (() => { const a = [143, 144, 145]; it3 = a.entries(); })();
  churn(); got.push([...it3!]);
  (() => { const a: any = [146, 147]; a[Symbol.isConcatSpreadable] = false; got.push([1].concat(a)); })();
  (() => { const a = [148, 149]; const b = a.sort((x, y) => y - x); got.push(b); })();
  (() => { const a = [150, 151]; const b = a.reverse(); const c = b.fill(152, 1); got.push(c); })();
  (() => { const a = [[153], [154]]; got.push(a.flat(), a.slice(1), a.pop(), a.shift()); })();
  (() => { const a = [155, 156]; got.push(Array.from(a), Array.of(a), Object.freeze(a), structuredClone(a)); })();
  (() => { const a = [157, 158]; got.push(Promise.resolve(a) instanceof Promise, new Set([a]), String(a), `${a}`, a + ""); })();
  check("runtime", () => got.map(x => x instanceof Set ? [...x] : x));
}

// generators and async functions: the frame is a heap cell
function* gen(): Generator<number[], number[], number[]> { const a = [160, 161]; const b = yield a; churn(); b.push(a.length); yield through(b); return [162, a[0]!]; }
function* genLocal(): Generator<number> { const a = [163, 164, 165]; for (const x of a) { churn(); yield x; } const b = pairOf(166); churn(); yield b[0]! + b[1]!; }
function pairOf(i: number): number[] { return [i, i + 1]; }
async function later(a: number[]): Promise<number[]> { const b = pairOf(168); await null; churn(); b.push(...a); return b; }
async function throwsLater(): Promise<void> { const b = pairOf(170); await null; throw b; }
function generators(): void {
  const g = gen(); const o: unknown[] = [];
  const first = g.next(); churn(); o.push(first.value);
  const second = g.next([1, 2, 3]); churn(); o.push(second.value);
  o.push(g.next([]).value, [...genLocal()]);
  check("generators", () => o);
}
async function asyncs(): Promise<void> {
  const o: unknown[] = [];
  o.push(await later([1, 2]));
  const ps = [1, 2, 3].map(i => later(pairOf(i))); churn(); o.push(await Promise.all(ps));
  try { await throwsLater(); } catch (e) { churn(); o.push(e); }
  o.push(await new Promise<number[]>(res => { const a = [172, 173]; res(a); }));
  o.push(await Promise.race([later([5]), later([6])]));
  check("async", () => o);
}

async function main() {
  for (let round = 0; round < 3; round++) { fields(); calls(); methods(); exceptions(); runtimeRoutes(); generators(); await asyncs(); }
  const seen = new Map<string, number>();
  for (const l of log) seen.set(l, (seen.get(l) ?? 0) + 1);
  for (const [l, n] of seen) console.log(n, l);
  console.log(sink);
}
main();
