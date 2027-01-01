// A generator object with a next or a return of its own: for..of, spread and Array.from call that one.
function* g(): Generator<number> { yield 1; yield 2; yield 3; }
function main(): void {
  const a = g(); a.next = () => ({ done: true, value: undefined }) as any; let n = 0; for (const x of a) n += x; console.log(n, [...g()].length);
  const b = g(); let k = 0; (b as any).next = function () { return k++ < 2 ? { done: false, value: 10 } : { done: true, value: 0 }; }; console.log([...b].join(), Array.from(b).length);
  const c: any = Object.create(g()); try { console.log([...c].length); } catch (e) { console.log((e as Error).name, (e as Error).message); }
  try { for (const x of c) console.log(x); } catch (e) { console.log((e as Error).name, (e as Error).message); }
  try { c.next(); } catch (e) { console.log((e as Error).name, (e as Error).message); }
  const d = g(); (d as any).return = () => { console.log("closed"); return {}; }; for (const x of d) { if (x === 2) break; } 
  const P = Object.getPrototypeOf(g); console.log(Object.getPrototypeOf(g()) === g.prototype, typeof P);
}
main();
export {};
