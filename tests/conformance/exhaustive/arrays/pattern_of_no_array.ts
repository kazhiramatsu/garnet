// An array pattern over a value typed an array or a tuple that is none: what its iteration protocol yields, or V8's TypeError.
const show = (name: string, f: () => unknown): void => { let r: unknown; try { r = f(); } catch (e) { r = (e as Error).name; } console.log(name, r); };
const j = (s: string): any => JSON.parse(s);
function* gen(): Generator<number> { try { for (let i = 0; ; i++) yield i; } finally { console.log("closed"); } }
const values: [string, any][] = [["array", [1, 2, 3]], ["object", j("{}")], ["like", j('{"0":1,"1":2,"length":2}')], ["string", j('"ab"')], ["number", 5], ["null", null], ["undefined", undefined], ["true", true], ["set", new Set([7, 8, 9])], ["map", new Map([[1, 2]])], ["typed", new Uint8Array([4, 5])], ["function", () => 1], ["short", [1]], ["empty", []], ["holes", [, 2]]];
type P = [number, number]; interface H { p: P; list: number[] }
const take = ([a, b]: P): unknown => [a, b];
function rest(...[a, b]: number[]): unknown { return [a, b]; }
for (const [name, v] of values) {
  show(name + " const", () => { const [a, b] = v as P; return [a, b]; });
  show(name + " list", () => { const [a, b = 5] = v as number[]; return [a, b]; });
  show(name + " rest", () => { const [a, ...b] = v as number[]; return [a, b]; });
  show(name + " hole", () => { const [, b] = v as number[]; return [b]; });
  show(name + " none", () => { const [] = v as number[]; return "ok"; });
  show(name + " assign", () => { let a = 0, b = 0; [a, b] = v as P; return [a, b]; });
  show(name + " assign rest", () => { let a = 0, b: number[] = []; [a, ...b] = v as number[]; return [a, b]; });
  show(name + " parameter", () => take(v));
  show(name + " nested", () => { const { p: [a, b] } = { p: v, list: v } as H; return [a, b]; });
  show(name + " for", () => { const r: unknown[] = []; for (const [a, b] of [v, v] as P[]) r.push(a, b); return r; });
  show(name + " callback", () => ([v] as P[]).map(([a, b]) => [b, a]));
  show(name + " map", () => { const r: unknown[] = []; for (const [k, [a, b]] of new Map<string, P>([["k", v]])) r.push(k, a, b); return r; });
}
show("generator", () => { const [a, b] = gen() as unknown as number[]; return [a, b]; }); show("generator assign", () => { let a, b; [a, b] = gen() as unknown as number[]; return [a, b]; });
show("swap", () => { let a = 1, b = 2; [a, b] = [b, a]; const [c, d] = [a + 1, b]; const t: P = [c, d]; const [e, f] = t; return [a, b, c, d, e, f]; }); show("rest params", () => rest(1, 2));
show("proxy", () => { const log: string[] = []; const [a, b] = new Proxy([1, 2, 3], { get(t, k, r) { log.push(String(k)); return Reflect.get(t, k, r); } }); return [a, b, log]; });
const two = (x: number): P => [x, x * 2]; let sum = 0; for (let i = 0; i < 10; i++) { const [p, q] = two(i); sum += p * q; } console.log(sum);
export {};
