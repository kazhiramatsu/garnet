// What a generator object is given (next, return, throw, other names) is what loops, patterns, yield* and for await call; the
// methods of its prototype on something that is no generator are a TypeError.
function* g(): Generator<number, string, unknown> { try { yield 1; yield 2; yield 3; } finally { console.log("fin"); } return "r"; }
const t = (f: () => unknown): void => { try { console.log(f()); } catch (e) { console.log((e as Error).name, (e as Error).message); } };
function main(): void {
  t(() => { const a = g(); a.return = ((v: any) => { console.log("own return", v); return { done: true, value: v }; }) as any; for (const x of a) if (x === 2) break; return a.next(); });
  t(() => { const a = g(); (a as any).return = undefined; for (const x of a) break; return a.next().value; });
  t(() => { const a = g(); (a as any).return = null; const [p] = a; return [p, a.next().value]; });
  t(() => { const a = g(); (a as any).return = 5; for (const x of a) break; return a.next().value; });
  t(() => { const a = g(); (a as any).return = () => 1; for (const x of a) break; return 0; });
  t(() => { const a = g(); (a as any).tag = 7; let s = 0; for (const x of a) s += x; return [s, (a as any).tag, a.next().done]; });
  t(() => { const a = Object.freeze(g()); return [...a]; });
  t(() => { const a = g(); (a as any).next = () => 3; return [...a]; });
  t(() => { const a = g(); (a as any).next = a.next; return [...a]; });
  t(() => { function* d(): Generator<number> { const i = g(); (i as any).next = function (v: any) { return { done: v === "stop", value: 9 }; }; yield* i; } const o = d(); return [o.next().value, o.next("x" as any).value, o.next("stop" as any).done]; });
  t(() => { function* d(): Generator<number> { const i = g(); (i as any).throw = function (v: any) { return { done: true, value: v }; }; yield* i; yield 77; } const o = d(); o.next(); return o.throw("z"); });
  t(() => { const a = g(); (a as any).throw = (v: any) => ({ done: false, value: v }); return a.throw(4); });
  const P = Object.getPrototypeOf(Object.getPrototypeOf(g()));
  for (const r of [{}, 5, undefined, [1], Object.create(g())] as any[]) for (const m of ["next", "return", "throw"]) t(() => P[m].call(r, 1));
  t(() => { const u = undefined as any as Generator<number>; return u.next(); });
  t(() => { const u = { next: () => ({ done: true, value: 1 }) } as any as Generator<number>; return u.next(); });
  t(() => { const u = [4, 5][Symbol.iterator]() as any as Generator<number>; let s = 0; for (const x of u) s += x; return s; });
}
async function* ag(): AsyncGenerator<number> { try { yield 1; yield 2; } finally { console.log("afin"); } }
async function amain(): Promise<void> {
  const a = ag(); (a as any).next = async () => ({ done: true, value: 0 }); let n = 0; for await (const x of a) n += x; console.log(n);
  const b = ag(); (b as any).return = async (v: any) => { console.log("aret", v); return {}; }; for await (const x of b) break; console.log(await b.next(), await b.return(3));
  const c = ag(); (c as any).throw = () => "thrown"; console.log(await c.throw(1)); const d = ag(); (d as any).x = 1; console.log(await d.next(), (await d.return(8)).value);
}
main(); amain();
{ const a: any = g(), b: any = ag(); const GF: any = Object.getPrototypeOf(function* () {}); console.log(a.constructor === GF, typeof b.constructor, a.constructor.constructor.name, Object.getPrototypeOf(Object.getPrototypeOf(a)).constructor === GF); }
export {};
