// A for..of over a value of no known type closes its iterator however it is left: break, return, throw, a labeled jump.
// A `for..of` over a value of no known kind closes its iterator however it is left: by a throw, and behind a finally.
const log: string[] = [];
const show = (n: string, f: () => unknown): void => { log.length = 0; try { const v = f(); console.log(n, v, log.join()); } catch (e) { console.log(n, (e as Error).message, log.join()); } };
const any = (x: unknown): any => x;
function* gen(name = "g", n = 3): Generator<number> { try { for (let i = 1; i <= n; i++) yield i; } finally { log.push(`close ${name}`); } }
const custom = (o: { next?: () => unknown; ret?: () => unknown } = {}): any => ({ [Symbol.iterator]() { let i = 0; return { next: o.next ?? (() => ({ value: ++i, done: i > 3 })), return: o.ret ?? (() => { log.push("return"); return {}; }) }; } });
show("a throw in the body", () => { for (const x of any(gen())) { if (x === 2) throw new Error("body"); } });
show("a throw that is caught outside", () => { try { for (const x of any(gen())) { void x; throw new Error("q"); } } catch { log.push("caught"); } return "after"; });
show("a throw that is caught inside", () => { let n = 0; for (const x of any(gen())) { try { throw new Error("q"); } catch { n += x; } } return n; });
show("a throw in a function that the body calls", () => { const deep = (k: number): number => { if (k === 0) throw new Error("deep"); return deep(k - 1); }; for (const x of any(gen())) deep(x + 3); });
show("a throw through two loops", () => { for (const x of any(gen("a"))) for (const y of any(gen("b"))) if (y === 2) throw new Error("two" + x); });
show("a throw after an inner loop ended", () => { for (const x of any(gen("a"))) { for (const y of any(gen("b", 1))) void y; throw new Error("x" + x); } });
show("a step that throws closes nothing", () => { for (const x of custom({ next: () => { throw new Error("step"); } })) void x; });
show("what return throws gives way", () => { for (const x of custom({ ret: () => { log.push("r"); throw new Error("lost"); } })) { void x; throw new Error("kept"); } });
show("what return throws after a break", () => { for (const x of custom({ ret: () => { log.push("r"); throw new Error("thrown"); } })) { void x; break; } });
show("a return that gives no object", () => { for (const x of custom({ ret: () => { log.push("r"); return 5; } })) { void x; break; } });
show("the same behind a throw", () => { for (const x of custom({ ret: () => { log.push("r"); return 5; } })) { void x; throw new Error("first"); } });
show("a break", () => { let n = 0; for (const x of any(gen())) { n += x; if (x === 2) break; } return n; });
show("a return", () => { for (const x of any(gen())) if (x === 2) return x; return 0; });
show("a return out of two", () => { for (const x of any(gen("a"))) for (const y of any(gen("b"))) if (y === 2) return x * 10 + y; return 0; });
show("a labeled break", () => { o: for (const x of any(gen("a"))) for (const y of any(gen("b"))) if (x + y === 3) break o; return "after"; });
show("a labeled continue", () => { let n = 0; o: for (const x of any(gen("a"))) for (const y of any(gen("b"))) { n += x * y; if (y === 1) continue o; } return n; });
show("out of a switch", () => { let n = 0; for (const x of any(gen())) { switch (x) { case 1: continue; case 2: return n; } n++; } return n; });
show("a break through a finally", () => { for (const x of any(gen())) { try { if (x === 2) break; } finally { log.push("fin" + x); } } return 1; });
show("a return through a finally", () => { for (const x of any(gen())) { try { return x; } finally { log.push("fin" + x); } } return 0; });
show("a throw through a finally", () => { for (const x of any(gen())) { try { throw new Error("t" + x); } finally { log.push("fin" + x); } } });
show("a finally between two loops", () => { o: for (const x of any(gen("a"))) { try { for (const y of any(gen("b"))) { if (y === 1) continue o; } } finally { log.push("fin" + x); } } return 1; });
show("arrays and strings", () => { const out: unknown[] = []; for (const src of [[1, 2], "ab", new Set([7]), new Map([[1, 2]]), new Uint8Array([4])]) { try { for (const x of any(src)) { out.push(x); if (out.length % 2) throw new Error("e"); } } catch { out.push("!"); } } return JSON.stringify(out); });
show("an array that grows", () => { const a = [1, 2]; let n = 0; for (const x of any(a)) { n += x; if (a.length < 5) a.push(10); } return n; });
show("many times", () => { let n = 0; for (let i = 0; i < 2000; i++) { try { for (const x of any(custom())) { if (x === 2 && i % 2) throw new Error("m"); n++; } } catch { n += 100; } } return [n, log.length].join(); });
show("a recursion of loops", () => { const walk = (d: number): number => { let n = 0; for (const x of any(gen("g" + d, 2))) { if (d === 3) throw new Error("bottom"); n += x + walk(d + 1); } return n; }; return walk(0); });
show("a generator that loops", () => { function* outer(): Generator<number> { for (const x of any(gen("in"))) yield x * 10; } const g = outer(); g.next(); g.return(0); return log.join(); });
show("a generator that is thrown into", () => { function* outer(): Generator<number> { for (const x of any(gen("in"))) yield x * 10; } const g = outer(); g.next(); try { g.throw(new Error("in")); } catch (e) { log.push((e as Error).message); } return 1; });
show("a loop that drives a generator that loops", () => { function* outer(): Generator<number> { for (const x of any(gen("in"))) { yield x; if (x === 2) throw new Error("gen"); } } for (const y of any(outer())) log.push("y" + y); });
show("for of over Map of any", () => { const m = new Map<string, any>([["k", gen("v")]]); for (const [k, it] of m) for (const x of it) { throw new Error(k + x); } });
show("sort callback", () => { for (const x of any(gen())) { [3, 1, 2].sort(() => { throw new Error("cmp" + x); }); } });
const wait = (): Promise<void> => new Promise((r) => setTimeout(r, 1));
const asyncs = async (): Promise<void> => {
  log.length = 0;
  try { for (const x of any(gen("async"))) { await wait(); if (x === 2) throw new Error("later"); } } catch (e) { console.log("async throw", (e as Error).message, log.join()); }
  log.length = 0;
  const one = async (k: string): Promise<number> => { let n = 0; for (const x of any(gen(k))) { await wait(); n += x; if (x === 2) break; } return n; };
  console.log("async side by side", await Promise.all([one("p"), one("q")]), log.join());
  log.length = 0;
  const sync = (): void => { for (const x of any(gen("s"))) { void x; throw new Error("sync"); } };
  try { for (const x of any(gen("o"))) { void x; await wait(); sync(); } } catch (e) { console.log("async over sync", (e as Error).message, log.join()); }
};
await asyncs();
export {};
