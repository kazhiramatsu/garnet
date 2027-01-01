// The same with returns, throws and nested finally blocks that jump themselves.
const log: string[] = [];
const show = (n: string, f: () => unknown): void => { log.length = 0; try { const v = f(); console.log(n, v, log.join()); } catch (e) { console.log(n, (e as Error).message, log.join()); } };
show("labeled continue", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { if (j === 1) continue outer; n++; } finally { log.push(`${i}${j}`); } } n += 100; } return n; });
show("labeled break", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { if (i === 1) break outer; n++; } finally { log.push(`${i}${j}`); } } n += 100; } return n; });
show("two finallys", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { try { for (let j = 0; j < 3; j++) { try { if (j === 1) continue outer; n++; } finally { log.push(`a${i}${j}`); } } n += 100; } finally { log.push("b" + i); } } return n; });
show("finally between the loops", () => { let n = 0; outer: for (const i of [1, 2, 3]) { try { for (const j of [1, 2, 3]) { if (j === 2) continue outer; if (i === 3) break outer; n++; } } finally { log.push("b" + i); } } return n; });
show("labeled block", () => { let n = 0; done: { try { if (log.length === 0) break done; n = 1; } finally { log.push("f"); } n = 2; } return n; });
show("block in a loop", () => { let n = 0; for (let i = 0; i < 3; i++) { b: { try { if (i === 1) break b; if (i === 2) continue; n++; } finally { log.push("f" + i); } n += 10; } n += 100; } return n; });
show("break past a block", () => { let n = 0; for (let i = 0; i < 3; i++) { b: { try { if (i === 1) break; if (i === 9) break b; n++; } finally { log.push("f" + i); } n += 10; } n += 100; } return n; });
show("from a catch", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { throw new Error("x"); } catch { if (j === 1) continue outer; n++; } finally { log.push(`${i}${j}`); } } } return n; });
show("switch on the way", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { switch (i) { case 1: try { continue outer; } finally { log.push("f"); } default: n++; } n += 10; } return n; });
show("while and do", () => { let i = 0, n = 0; outer: while (i < 3) { i++; let j = 0; do { j++; try { if (j === 2) continue outer; n++; } finally { log.push(`${i}${j}`); } } while (j < 5); } return n; });
show("finally that jumps itself", () => { let n = 0; outer: for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { try { if (i === 0) continue outer; throw new Error("lost"); } finally { log.push(`${i}${j}`); if (i === 1) break outer; } } } return n; });
show("closures keep their turn", () => { const fs: (() => number)[] = []; outer: for (let i = 0; i < 3; i++) { for (const j of [7, 8]) { try { fs.push(() => i * 10 + j); if (j === 7) continue outer; } finally { log.push("f" + i); } } } return fs.map((f) => f()).join(); });
export {};
