// The runtime's own ways into the program with an array it was only lent: `this` of an accessor found through a hole,
// the species lookup, isConcatSpreadable, a replaced iterator, conversions, hasInstance. The array is made in a
// function that returns before what the program saved is read.
let sink = 0;
function churnOnce(i: number): number {
  const a = [i, -1]; const b = [i, -2, -3]; const c = [i, -4, -5, -6, -7]; const d: number[] = [];
  for (let k = 0; k < 12; k++) d.push(-k);
  return a[1]! + b[2]! + c[4]! + d.length;
}
function churn(): void { for (let i = 0; i < 40; i++) sink += churnOnce(i); }
let saved: any[] = [];
const out: string[] = [];
function show(name: string): void {
  churn();
  const parts: string[] = [];
  for (let i = 0; i < saved.length; i++) { const a = saved[i]; let t = ""; for (let k = 0; k < a.length; k++) t += (k ? "," : "") + a[k]; parts.push("[" + t + "]"); }
  out.push(name + ": " + parts.length + " " + parts.join(" "));
  saved = [];
}
const proto: any = Array.prototype;
function withProto(key: PropertyKey, d: PropertyDescriptor, run: () => void, name: string): void {
  const old = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, { configurable: true, ...d });
  try { run(); } finally { if (old) Object.defineProperty(proto, key, old); else delete proto[key]; }
  show(name);
}

function holeRead(i: number): number { const a = [i, 1]; return (a[5] as number) + a.length; }
function holeReadLocal(i: number, k: number): number { const a = [i, 2]; let s = 0; for (let j = 0; j <= k; j++) s += (a[j] ?? 0); return s; }
function holeWrite(i: number): number { const a = [i, 3]; a[6] = 9; return a.length; }
function holeMethods(i: number): number { const a: number[] = [i, 4]; a.length = 6; return a.indexOf(42) + a.join("-").length + a.includes(42 as number).toString().length; }
function species(i: number): number { const a = [i, 5, 6]; const b = a.slice(1); const c = a.map(x => x + 1); const d = a.filter(x => x > 5); const e = a.concat([7]); return b.length + c.length + d.length + e.length; }
function spreadable(i: number): number { const a = [i, 8]; const b = [i, 9]; const c = a.concat(b); return c.length; }
function iterates(i: number): number {
  const a = [i, 10, 11]; let s = 0;
  for (const x of a) s += x;
  const b = [...a]; const [p, q] = a; const st = new Set(a); const f = Array.from(a);
  return s + b.length + p! + q! + st.size + f.length + Math.max(...a);
}
function converts(i: number): string { const a = [i, 12]; return `${a}` + a + String(a) + (a as any == "x"); }
function numbers(i: number): number { const a = [i]; return Number(a) + ((a as any) > 1 ? 1 : 0) + (+(a as any)); }
function jsons(i: number): string { const a = [i, 13]; return JSON.stringify(a) + JSON.stringify({ a }); }
class Any { static [Symbol.hasInstance](v: unknown): boolean { saved.push(v); return true; } }
class Below extends Any {}
function instance(i: number): number { const a: unknown = [i, 14]; return (a instanceof Any ? 1 : 0) + (a instanceof Below ? 2 : 0) + (a instanceof Array ? 4 : 0); }
function tagged(s: TemplateStringsArray, ...v: number[][]): number { saved.push(v[0]); return s.length; }
function template(i: number): number { const a = [i, 15]; return tagged`x${a}y`; }

withProto("5", { get(this: any) { saved.push(this); return 42; } }, () => { for (let i = 0; i < 3; i++) sink += holeRead(i); }, "hole get");
withProto("4", { get(this: any) { saved.push(this); return 1; } }, () => { for (let i = 0; i < 3; i++) sink += holeReadLocal(i, 5); }, "hole get in a loop");
withProto("6", { set(this: any, _v: unknown) { saved.push(this); }, get() { return 0; } }, () => { for (let i = 0; i < 3; i++) sink += holeWrite(i); }, "hole set");
withProto("3", { get(this: any) { if (saved.length < 3) saved.push(this); return 41; } }, () => { for (let i = 0; i < 3; i++) sink += holeMethods(i); }, "hole methods");
withProto(Symbol.isConcatSpreadable, { get(this: any) { if (saved.length < 9) saved.push(this); return undefined; } }, () => { for (let i = 0; i < 3; i++) sink += spreadable(i); }, "spreadable get");
withProto(Symbol.isConcatSpreadable, { value: false, writable: true }, () => { for (let i = 0; i < 3; i++) { sink += spreadable(i); } }, "not spreadable");
withProto("toString", { value(this: any) { saved.push(this); return "x"; }, writable: true }, () => { for (let i = 0; i < 2; i++) sink += converts(i).length; }, "toString");
withProto("valueOf", { value(this: any) { saved.push(this); return 3; }, writable: true }, () => { for (let i = 0; i < 2; i++) sink += numbers(i); }, "valueOf");
withProto(Symbol.toPrimitive, { value(this: any, _h: string) { saved.push(this); return "7"; }, writable: true }, () => { for (let i = 0; i < 2; i++) sink += numbers(i) + converts(i).length; }, "toPrimitive");
withProto("toJSON", { value(this: any) { saved.push(this); return "j"; }, writable: true }, () => { for (let i = 0; i < 2; i++) sink += jsons(i).length; }, "toJSON");
for (let i = 0; i < 2; i++) sink += instance(i); show("hasInstance");
for (let i = 0; i < 2; i++) sink += template(i); show("tagged");
withProto("constructor", { get(this: any) { if (saved.length < 9) saved.push(this); return Array; } }, () => { for (let i = 0; i < 3; i++) sink += species(i); }, "species get");
const values = proto.values;
withProto(Symbol.iterator, { value(this: any) { saved.push(this); return values.call(this); }, writable: true }, () => { for (let i = 0; i < 3; i++) sink += iterates(i); }, "iterator");
for (const o of out) console.log(o);
console.log(sink);
