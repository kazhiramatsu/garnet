// A labeled break or continue that leaves a try: every finally on its way runs, in order.
const log: string[] = [];
const show = (n: string, f: () => unknown): void => { log.length = 0; try { const v = f(); console.log(n, v, log.join()); } catch (e) { console.log(n, (e as Error).message, log.join()); } };
show("continue across switch and finally", () => { let n = 0; for (let i = 0; i < 3; i++) { switch (i) { case 1: try { continue; } finally { log.push("f" + i); } default: n += 10; } n++; } return n; });
show("break across switch", () => { let n = 0; for (let i = 0; i < 3; i++) { switch (i) { default: try { if (i === 1) break; n += 5; } finally { log.push("f" + i); } n += 100; } n++; } return n; });
show("return across two", () => { for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { try { try { if (j === 1) return i * 10 + j; } finally { log.push("a" + j); } } finally { log.push("b" + j); } } return -1; });
show("return value before finally", () => { let x = 1; for (;;) { try { return x; } finally { x = 9; log.push("f"); } } });
show("finally overrides return", () => { for (let i = 0; i < 2; i++) { try { return "r"; } finally { log.push("f" + i); if (i === 0) continue; } } return "end"; });
show("finally overrides throw", () => { for (let i = 0; i < 2; i++) { try { throw new Error("q"); } finally { log.push("f" + i); if (i === 0) continue; else break; } } return "end"; });
show("continue in try in while", () => { let i = 0; while (i < 3) { i++; try { if (i === 2) continue; log.push("b" + i); } finally { log.push("f" + i); } } return i; });
show("continue in do", () => { let i = 0; do { i++; if (i === 2) continue; log.push("b" + i); } while (i < 4); return i; });
show("do in finally", () => { let i = 0; do { i++; try { if (i === 2) continue; if (i === 3) break; log.push("b" + i); } finally { log.push("f" + i); } } while (i < 4); return i; });
export {};
