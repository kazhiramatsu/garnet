// A parameter the resolved calls give an object or undefined (`mu_params`): the direct body takes it for an object once
// a test has left undefined out. A call the join does not see (a method by a computed key) enters the generic entry,
// which must test the argument and send what does not fit to the wide entry. It did not: a null that reached the
// parameter through `m.get(k)!` was read as a cell (a fault; V8 throws a TypeError). Session 374's review.
class Nd {
  next: Nd | undefined = undefined;
  v: string;
  constructor(v: string) { this.v = v; }
}
class C {
  m(p: Nd): string {
    if (p === undefined) return "none";
    return "got:" + p.v;
  }
  n(p: Nd): string {
    if (p === undefined) return "n-none";
    return "n-got:" + p.v;
  }
}
function main() {
  const c = new C();
  const a = new Nd("a");
  const b = new Nd("b");
  a.next = b;
  console.log(c.m(a), c.m(a.next!), c.m(b.next!));
  console.log(c.n(a), c.n(a.next!), c.n(b.next!));
  const keys: ("m" | "n")[] = ["m", "n"];
  const mm = new Map<string, Nd | null>();
  mm.set("a", null);
  for (const k of keys) {
    try {
      console.log(k, c[k](mm.get("a")!));
    } catch (e) {
      console.log(k, "threw " + (e as Error).constructor.name);
    }
  }
}
main();
