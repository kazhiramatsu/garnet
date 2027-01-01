// Labeled jumps out of loops and through finally blocks, in functions, generators and async functions.
const log: string[] = [];
const show = (n: string, f: () => unknown): void => { log.length = 0; try { const v = f(); console.log(n, v, log.join()); } catch (e) { console.log(n, (e as Error).message, log.join()); } };
function* gen(name = "g", n = 3): Generator<number> { try { for (let i = 1; i <= n; i++) yield i; } finally { log.push(`close ${name}`); } }
show("typed labeled continue", () => { let n = 0; o: for (const x of gen("a")) { for (const y of gen("b")) { n += x * y; if (y === 2) continue o; } } return n; });
show("typed labeled break", () => { o: for (const x of gen("a")) for (const y of gen("b")) if (x + y === 3) break o; return 1; });
show("typed through finally", () => { let n = 0; o: for (const x of gen("a")) { try { for (const y of gen("b")) { try { n += y; if (y === 2) continue o; } finally { log.push(`f${x}${y}`); } } } finally { log.push("F" + x); } } return n; });
show("in a generator", () => { function* g(): Generator<number> { o: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { yield i * 10 + j; if (j === 1) continue o; } finally { log.push(`${i}${j}`); } } } } return [...g()].join(); });
show("in a generator left", () => { function* g(): Generator<number> { o: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { yield i * 10 + j; if (i === 1) break o; } finally { log.push(`${i}${j}`); } } } yield 99; } return [...g()].join(); });
const wait = (): Promise<void> => new Promise((r) => setTimeout(r, 1));
const a = async (): Promise<void> => { log.length = 0; let n = 0; o: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { await wait(); if (j === 1) continue o; if (i === 2) break o; n++; } finally { await wait(); log.push(`${i}${j}`); } } } console.log("async", n, log.join()); };
await a();
const b = async (): Promise<void> => { log.length = 0; let n = 0; for (let i = 0; i < 3; i++) { b: { try { await wait(); if (i === 1) break b; if (i === 2) break; n++; } finally { log.push("f" + i); } n += 10; } n += 100; } console.log("async block", n, log.join()); };
await b();
export {};
