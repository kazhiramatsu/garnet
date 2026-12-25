// @oracle esnext
// An element of Array.prototype or Object.prototype takes part in a store through an array's hole.
// An accessor or a read-only element on Array.prototype or Object.prototype: a store that would make a new
// element of an array finds it first.
function attempt(label: string, f: () => unknown): void {
  try { console.log(label, JSON.stringify(f())); }
  catch (e) { console.log(label, (e as Error).constructor.name, (e as Error).message); }
}
const seen: string[] = [];
function matrix(tag: string): void {
  const a = (): number[] => [7];
  attempt(tag + " push", () => { const x = a(); x.push(8); return [x.length, Object.keys(x)]; });
  attempt(tag + " push value", () => { const x = a(); const n = x.push(8, 9); return [n, Object.keys(x)]; });
  attempt(tag + " push empty", () => { const x: number[] = []; x.push(8); return [x.length, Object.keys(x)]; });
  attempt(tag + " store", () => { const x = a(); x[1] = 8; return [x.length, Object.keys(x)]; });
  attempt(tag + " store var", () => { const x = a(); for (let i = 0; i < 3; i++) x[i] = i; return [x.length, Object.keys(x)]; });
  attempt(tag + " store own", () => { const x = [1, 2, 3]; x[1] = 8; x[1] += 1; return x; });
  attempt(tag + " store hole", () => { const x: number[] = [1, , 3] as number[]; x[1] = 8; return Object.keys(x); });
  attempt(tag + " store any", () => { const x: any = a(); x[1] = 8; return [x.length, Object.keys(x)]; });
  attempt(tag + " store str", () => { const x: any = a(); x["1"] = 8; return [x.length, Object.keys(x)]; });
  attempt(tag + " push any", () => { const x: any = a(); x.push(8); return [x.length, Object.keys(x)]; });
  attempt(tag + " push call", () => { const x = a(); Array.prototype.push.call(x, 8); return [x.length, Object.keys(x)]; });
  attempt(tag + " push spread", () => { const x = a(); x.push(...[8, 9]); return [x.length, Object.keys(x)]; });
  attempt(tag + " unshift", () => { const x = a(); x.unshift(8); return [x.length, Object.keys(x)]; });
  attempt(tag + " splice", () => { const x = a(); x.splice(0, 0, 8); return [x.length, Object.keys(x)]; });
  attempt(tag + " fill", () => { const x = new Array<number>(3); x.fill(8); return [x.length, Object.keys(x)]; });
  attempt(tag + " literal", () => { const x = [7, 8, 9]; return x; });
  attempt(tag + " spread", () => { const x = [...a(), 8, ...a()]; return x; });
  attempt(tag + " map", () => [1, 2, 3].map((v) => v + 1));
  attempt(tag + " filter", () => [1, 2, 3].filter((v) => v > 1));
  attempt(tag + " slice", () => [1, 2, 3].slice(0, 2));
  attempt(tag + " concat", () => [1].concat([2, 3]));
  attempt(tag + " from", () => Array.from({ length: 3 }, (_, i) => i));
  attempt(tag + " split", () => "a,b,c".split(","));
  attempt(tag + " parse", () => JSON.parse("[1,2,3]"));
  attempt(tag + " keys", () => Object.keys({ a: 1, b: 2 }));
  attempt(tag + " reverse", () => { const x: number[] = [1, , 3] as number[]; x.reverse(); return Object.keys(x); });
  attempt(tag + " sort", () => [3, 1, 2].sort());
  attempt(tag + " destructure", () => { const [p, ...q] = [1, 2, 3]; return [p, q]; });
  attempt(tag + " rest", () => ((...r: number[]) => r)(1, 2, 3));
  attempt(tag + " object", () => { const o: Record<number, number> = {}; o[1] = 8; return Object.keys(o); });
  console.log(tag, "seen", seen.splice(0, seen.length === 0 ? 0 : seen.length).length);
}
matrix("before");
Object.defineProperty(Array.prototype, "1", { get() { return 41; }, configurable: true });
matrix("getter");
delete (Array.prototype as any)[1];
matrix("deleted");
let got = 0;
Object.defineProperty(Array.prototype, "1", { get() { return 41; }, set(v: number) { got += v; }, configurable: true });
matrix("setter");
console.log("got", got);
delete (Array.prototype as any)[1];
Object.defineProperty(Array.prototype, "1", { value: 42, writable: false, configurable: true });
matrix("readonly");
delete (Array.prototype as any)[1];
Object.defineProperty(Object.prototype, "1", { get() { return 43; }, configurable: true });
matrix("object");
delete (Object.prototype as any)[1];
matrix("after");
