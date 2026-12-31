// Reads of several fields of one object with nothing between them are answered by one look at its layout, when each is
// plain data of its own. Whatever else a field is, the reads happen one by one and in order.
const log: string[] = [];
const two = (o: any): any => { const { a, b } = o; return a + "/" + b; };
const sum = (o: any): any => o.a + o.b;
const six = (o: any): any[] => { const { a, b, c, d, e, f } = o; return [a, b, c, d, e, f]; };
const same = (o: any): any => o.a + o.a + o.b;
const chain = (o: any): any => { let p = o; const a = p.a; p = p.next; const b = p.a; p = p.next; return [a, b, p.a, p.b].join(); };
const defaults = (o: any): any => { const { a = "da", b = "db", z = "dz" } = o; return [a, b, z].join(); };
const call = (o: any): any => Math.max(o.a, o.b, o.c);
const copy = (o: any): any => ({ b: o.b, a: o.a, c: o.c });
const attempt = (f: (o: any) => any, o: any): string => { try { return String(f(o)); } catch (e) { return (e as Error).name; } };

function objects(i: number): any[] {
  const wide: any = {}; for (let k = 0; k < 40; k++) wide["w" + k] = k; wide.b = i; wide.a = -i;
  const huge: any = {}; for (let k = 0; k < 140; k++) huge["h" + k] = k; huge.a = i; huge.b = i + 1;
  const late: any = { b: 2 }; late.c = 3; late.a = i;
  const gone: any = { a: i, x: 1, b: 5 }; delete gone.x;
  class K { a = i; b = "k"; c = 1; }
  class G { get a() { log.push("a"); return i; } b = 7; }
  const effect: any = { b: 1, get a() { this.b = "changed"; return "first"; } };
  const order: any = { get a() { log.push("get a"); return 1; }, get b() { log.push("get b"); return 2; } };
  const arr: any = [1, 2]; arr.a = "ar"; arr.b = "rr";
  const fn: any = () => 0; fn.a = "fa"; fn.b = "fb";
  return [
    { a: i, b: i + 1, c: i + 2, d: 1, e: 2, f: 3 }, { c: 9, b: "s", a: null }, late, gone, wide, huge, Object.freeze({ a: "fz", b: i }),
    { a: i }, { b: i }, {}, Object.create({ a: "pa", b: "pb" }), Object.assign(Object.create({ a: "up", b: "ub" }), { b: "own" }),
    new K(), new G(), effect, order, arr, fn, new Proxy({ a: 1, b: 2 }, { get(t: any, k) { log.push("trap " + String(k)); return t[k]; } }),
    "text", 5, null, undefined, { a: undefined, b: i }, { a: 1.5, b: -0, c: NaN }, { a: { v: 1 }, b: [1], c: 2 ** 40 },
  ];
}
const fs = [two, sum, six, same, defaults, call, (o: any) => JSON.stringify(copy(o))];
let hash = 0;
for (let i = 0; i < 30; i++) {
  const row: string[] = [];
  for (const o of objects(i)) for (const f of fs) row.push(attempt(f, o));
  const text = row.join("|");
  for (let k = 0; k < text.length; k++) hash = (Math.imul(hash, 31) + text.charCodeAt(k)) | 0;
  if (i === 29) console.log(text);
}
console.log(hash, log.length, log.slice(0, 24).join(" "));
const n3: any = { a: "n3", b: "end" }, n2: any = { x: 0, a: "n2", next: n3 }, n1: any = { a: "n1", next: n2 };
for (let i = 0; i < 6; i++) if (chain(n1) !== "n1,n2,n3,end") console.log("wrong chain");

// a site that settled on a layout: one of the fields turns into something else
const s: any = { a: 1, b: 2, c: 3 }, seen: string[] = [];
for (let i = 0; i < 20; i++) sum(s);
s.b = "x"; seen.push(two(s));
Object.defineProperty(s, "a", { get() { s.b = "by a"; return "A"; }, configurable: true }); seen.push(two(s));
delete s.b; seen.push(two(s));
Object.defineProperty(s, "a", { value: 4, writable: true }); seen.push(two(s), String(sum(s)));
Object.setPrototypeOf(s, { b: "inherited" }); seen.push(two(s));
console.log(seen.join(" "));

// the values are held while they wait for each other: objects made between the reads and their use
let kept = 0;
for (let i = 0; i < 3000; i++) {
  const o: any = { a: { v: i }, b: { v: i + 1 }, c: "c" + i };
  const { a, b, c } = o;
  o.a = o.b = o.c = null;
  const junk = []; for (let k = 0; k < 10; k++) junk.push({ k: "j" + k });
  if (a.v === i && b.v === i + 1 && c === "c" + i && junk.length === 10) kept++;
}
console.log(kept);
