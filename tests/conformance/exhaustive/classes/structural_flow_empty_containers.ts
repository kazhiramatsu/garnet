// A class keeps its struct reads while no value of another kind reaches a position typed with it
// (class_extract.ts, the structural flow). `new Map()` is a `Map<any, any>` that holds nothing: assigned
// through a chain or a `??=` it brings no value. A container that does hold one brings it, through the
// same chain.
class P {
  x: number;
  y: number;
  constructor(x: number, y: number) { this.x = x; this.y = y; }
  sum(): number { return this.x + this.y; }
}

class Registry {
  byName: Map<string, P> | undefined;
  seen: Set<P> | undefined;
  list: P[] | undefined;
  add(name: string, p: P): void {
    let byName = this.byName;
    if (byName === undefined) this.byName = byName = new Map();
    byName.set(name, p);
    (this.seen ??= new Set()).add(p);
    const list = (this.list ||= new Array());
    list.push(p);
  }
  total(): number {
    let t = 0;
    for (const p of this.byName!.values()) t += p.x * 10 + p.y;
    for (const p of this.seen!) t += p.sum();
    for (const p of this.list!) t += p.x;
    return t;
  }
}

function emptyChains(): void {
  const r = new Registry();
  r.add("a", new P(1, 2));
  r.add("b", new P(3, 4));
  console.log(r.total(), r.byName!.size, r.seen!.size, r.list!.length);
}

// the same shapes with a container that holds a value which is no P
class Q {
  x: number;
  y: number;
  constructor(x: number, y: number) { this.x = x; this.y = y; }
  sum(): number { return this.x + this.y; }
}
function filled(): Map<any, any> {
  const m = new Map();
  m.set("k", { x: 5, y: 6, sum() { return 100; } });
  return m;
}
function filledSet(): Set<any> {
  const s = new Set();
  s.add({ x: 7, y: 8, sum() { return 200; } });
  return s;
}
let held: Map<string, Q> | undefined;
let heldSet: Set<Q> | undefined;
function filledChains(): void {
  let m: Map<string, Q>;
  held = m = filled();
  const q = m.get("k")!;
  console.log(q.x, q.y, q.sum(), held.get("k")!.x);
  const s = (heldSet ??= filledSet());
  for (const e of s) console.log(e.x, e.y, e.sum());
  const real = new Q(1, 2);
  console.log(real.x, real.y, real.sum());
}

emptyChains();
filledChains();
