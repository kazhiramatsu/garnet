// A wide entry is the body again for the arguments that failed the parameters' facts; the facts of what the functions
// return and of what fields hold were proved from the direct bodies, which only fitting arguments enter. A wide body
// read `id__wide(p).v` through `id`'s return fact (untested), and stored an untested argument into a field read
// without a test elsewhere (a fault each; V8 throws a TypeError). A wide body trusts no callee's return now, and its
// store of a field with a fact takes the runtime's checking store. Session 374's review.
// conf: whole fields (null into a field typed with a class: a TypeError under TSAOT_COMPACT_REFS)
class Nd {
  v: string;
  constructor(v: string) { this.v = v; }
}
let counter = 0;
function id(p: Nd): Nd {
  if (counter++ > 1000000) console.log("many");
  return p;
}
class CallsId {
  m(p: Nd): string {
    if (counter > 2000000) console.log("m");
    const r = id(p);
    return "got:" + r.v;
  }
  n(p: Nd): string {
    if (counter > 3000000) console.log("n");
    const r = id(p);
    return "n-got:" + r.v;
  }
}
function returns() {
  const c = new CallsId();
  const a = new Nd("a");
  const b = new Nd("b");
  console.log(c.m(a), c.m(b));
  console.log(c.n(a), c.n(b));
  const keys: ("m" | "n")[] = ["m", "n"];
  const mm = new Map<string, Nd | null>();
  mm.set("a", null);
  for (const k of keys) {
    try {
      console.log(k, c[k](mm.get("a")!));
    } catch (e) {
      console.log(k, "threw " + (e as Error).constructor.name);
    }
    try {
      console.log(k, c[k](mm.get("zz")!));
    } catch (e) {
      console.log(k, "threw " + (e as Error).constructor.name);
    }
  }
}
returns();
class Dg { g: string = "dg"; }
let cnt2 = 0;
class Stores {
  f: Dg;
  constructor() { this.f = new Dg(); }
  setF(p: Dg): void { if (cnt2++ > 1000000) console.log("x"); this.f = p; }
  setG(p: Dg): void { if (cnt2++ > 2000000) console.log("y"); this.f = p; }
  read(): string { return "read:" + this.f.g; }
}
function stores() {
  const c = new Stores();
  c.setF(new Dg());
  c.setG(new Dg());
  console.log(c.read());
  const keys: ("setF" | "setG")[] = ["setF", "setG"];
  const mm = new Map<string, Dg | null>();
  mm.set("a", null);
  for (const k of keys) {
    c[k](mm.get("a")!);
    try {
      console.log(c.read());
    } catch (e) {
      console.log("threw", (e as Error).constructor.name);
    }
  }
}
stores();
