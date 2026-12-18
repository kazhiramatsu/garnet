// A Proxy `has` trap freezes an object the function goes on to write (`k in proxy` between two stores).
// A store to the frozen object is a TypeError (the module is strict). The branch's whole-program freeze facts
// (TSAOT_FROZEN_ELIDE_V2, now off by default) did not see this route and elided the store's frozen test:
// the store went through. One of the routes of tests/open_cases/freeze_elision/.
class P { x: number = 0; }
let leak: P | null = null;
const handler: ProxyHandler<any> = {
  has(t: any, k: string | symbol) { if (leak !== null) Object.freeze(leak); return k in t; },
};
function f(o: { a?: number }): boolean {
  const p = new P();
  leak = p;
  p.x = 1;
  const b = "a" in o;
  p.x = 2;
  return b;
}
function main() {
  const prox = new Proxy({ a: 1 }, handler);
  try { console.log(f(prox)); } catch (e) { console.log(e instanceof TypeError ? "TypeError" : "other"); }
  console.log(leak!.x, Object.isFrozen(leak));
}
main();
