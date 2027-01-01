// A labelled jump out of a try with a finally, in functions that suspend, in switch and in a plain block.
const log: string[] = [];
const wait = (x: number): Promise<number> => new Promise((r) => setTimeout(() => r(x), 0));
async function a(n: number): Promise<string> {
  let s = "";
  outer: for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      try { s += i * 10 + (await wait(j)) + ","; if (j === 1) { if (i === n) break outer; continue outer; } } finally { s += "f"; await wait(0); s += "g"; }
      s += "e";
    }
    s += "never";
  }
  return s;
}
function* g(n: number): Generator<string, string, unknown> {
  outer: for (let i = 0; i < 3; i++) {
    for (const j of [0, 1, 2]) {
      try { try { yield i + ":" + j; if (j === 1 && i < n) continue outer; if (i === n) break outer; } finally { yield "inner"; } } finally { log.push("out" + i + j); yield "outer"; }
    }
  }
  return "end";
}
async function* ag(): AsyncGenerator<number> {
  const src = { async *[Symbol.asyncIterator]() { try { yield 1; yield 2; yield 3; } finally { log.push("closed"); } } };
  outer: for (let i = 0; i < 2; i++) { for await (const x of src) { try { yield x + i; if (x === 2) continue outer; } finally { log.push("f" + x); } } }
}
block: { try { log.push("in"); break block; } finally { log.push("fin"); } }
sw: switch (1 as number) { case 1: try { break sw; } finally { log.push("swf"); } default: log.push("no"); }
const ret = (): string => { l: for (;;) { try { return "r"; } finally { break l; } } return "after"; };
(async () => {
  console.log(await a(0), await a(2), await a(5)); console.log([...g(1)].join(), [...g(9)].join());
  const it = g(1); it.next(); console.log(it.return("x"), it.next(), it.next(), it.next());
  const seen: number[] = []; for await (const x of ag()) seen.push(x); console.log(seen.join(), ret(), log.join());
})();
export {};
