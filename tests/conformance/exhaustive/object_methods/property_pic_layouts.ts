// A site's cache keeps up to four layouts, each where bits of the layout's number say. Many layouts, in changing
// company, through the same sites: every read must give the receiver's own property, whatever the site knew before.
function layout(n: number, id: number): any {
  const o: any = {};
  for (let k = 0; k < (n & 7); k++) o["p" + ((n >> 3) + k)] = -1 - k;
  o.v = id;
  if (n & 8) o.tail = -9;
  o.w = id * 2;
  return o;
}
class Holder { a = -3; v: any; w: any; constructor(id: number) { this.v = id; this.w = id * 2; } }
class Derived extends Holder { b = -4; }
function kind(n: number, id: number): any {
  const o = layout(n, id);
  switch (n % 13) {
    case 1: return Object.freeze(o);
    case 2: return Object.seal(o);
    case 3: return Object.preventExtensions(o);
    case 4: { delete o.p3; o.gone = 1; delete o.gone; return o; }
    case 5: return new Holder(id);
    case 6: return new Derived(id);
    case 7: { const c = Object.create(null); c.v = id; c.w = id * 2; return c; }
    case 8: { let v: any = id; const c: any = { pad: 0, get v() { return v; }, set v(x) { v = x; } }; c.w = id * 2; return c; }
    case 9: return Object.create(o);
    case 10: { const a: any = [7, 8]; a.v = id; a.w = id * 2; return a; }
    case 11: { const f: any = function () { return 1; }; f.v = id; f.w = id * 2; return f; }
    default: return o;
  }
}
const reads: ((o: any) => any)[] = [
  o => o.v, o => o.v + o.w, o => [o.v, o.w].join(), o => { const { v, w } = o; return v * w; },
  o => { let t = 0; for (let i = 0; i < 3; i++) t += o.v; return t; }, o => (o.w, o.v, o.w),
];
const wants: ((id: number) => any)[] = [id => id, id => id * 3, id => id + "," + id * 2, id => id * id * 2, id => id * 3, id => id * 2];
let seed = 12345;
function next(n: number): number { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }

let wrong = 0, count = 0;
for (let round = 0; round < 60; round++) {
  // a company of one to nine layouts, seen in turn: the site settles on it, then meets the next one
  const size = 1 + next(9), company: any[] = [], ids: number[] = [];
  for (let i = 0; i < size; i++) { const id = 1 + next(1000); ids.push(id); company.push(round % 3 ? kind(next(200), id) : layout(next(200), id)); }
  for (let turn = 0; turn < 40; turn++) {
    const i = turn % size;
    for (let r = 0; r < reads.length; r++) { count++; if (reads[r](company[i]) !== wants[r](ids[i])) wrong++; }
  }
}
console.log("reads", count, "wrong", wrong);

// the same for stores: an object that takes none refuses, the others hold what was written
const store = (o: any, x: any): void => { o.v = x; };
let refused = 0, lost = 0;
for (let round = 0; round < 60; round++) {
  const size = 1 + next(9), company: any[] = [];
  for (let i = 0; i < size; i++) company.push(kind(next(200), i));
  for (let turn = 0; turn < 40; turn++) {
    const o = company[turn % size], x: any = turn % 5 === 4 ? "s" + turn : turn % 7 === 6 ? turn / 4 : turn;
    try { store(o, x); if (o.v !== x) lost++; } catch (e) { refused++; if (!Object.isFrozen(o) && Object.isExtensible(o) === false && Object.isSealed(o)) lost++; if (!(e instanceof TypeError)) lost++; }
  }
}
console.log("refused", refused, "lost", lost);

// what a settled site must still notice: the key moves, turns into an accessor, goes away, the object is frozen
const site = (o: any): any => o.v;
const a = layout(1, 10), b = layout(2, 20), c = layout(3, 30), d = layout(4, 40);
const out: any[] = [];
for (let i = 0; i < 20; i++) for (const o of [a, b, c, d]) if (site(o) !== o.w / 2) out.push("wrong");
Object.defineProperty(a, "v", { get() { return "got"; }, configurable: true, enumerable: true });
delete b.v;
c.v = "text";
Object.freeze(d);
out.push(site(a), site(b), site(c), site(d));
b.v = "back";
Object.defineProperty(a, "v", { value: 11, writable: false });
out.push(site(a), site(b), site(c), site(d));
for (const o of [a, d]) try { o.v = 1; out.push("stored"); } catch (e) { out.push((e as Error).name); }
console.log(out.join(" "), Object.keys(b).join());
for (const x of [null, undefined, 5, "str", true, Symbol.iterator] as any[]) try { console.log(String(site(x))); } catch (e) { console.log((e as Error).message); }
