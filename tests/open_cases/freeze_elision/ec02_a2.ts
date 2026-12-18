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
