// Getters that hand back a number that is not there, an enum's field read from an object literal, and values that come as any.
const m = new Map<string, number>([["a", 1]]);
class A {
  get #v(): number { return m.get("z")!; }
  show(): string { return `${this.#v} ${this.#v === undefined}`; }
  static get s(): number { return m.get("y")!; }
  get w(): number { return m.get("a")!; }
  get flags(): number { return m.get("q")!; }
}
interface HasFlags {
  flags: number;
  w: number;
}
const o: HasFlags = { flags: 3, get w(): number { return m.get("zz")!; } };
for (const x of [new A(), o] as HasFlags[])
  console.log(x.flags, x.w, x.flags === undefined, typeof x.w);
console.log(new A().show(), A.s, typeof A.s, new A().flags, new A().w);
const k = "dyn";
const p = { get [k](): number { return m.get("n")!; } } as Record<string, number>;
console.log(p.dyn, p[k]);
const enum F {
  A = 1,
  B = 2
}
enum K {
  X = 1,
  Y
}
class N {
  kind: K;
  fl: F;
  constructor(k: K) { this.kind = k; this.fl = F.A; }
}
const lit: N = { kind: undefined as unknown as K, fl: F.B };
const ns: N[] = [new N(K.X), lit];
for (const n of ns) {
  console.log(n.kind, n.kind === K.X, n.fl);
}
function kindOf(n: N): K { return n.kind; }
console.log(ns.map(kindOf), kindOf(lit), (kindOf(lit) | 0));
