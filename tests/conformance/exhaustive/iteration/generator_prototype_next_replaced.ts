const P = Object.getPrototypeOf(Object.getPrototypeOf((function* () {})())) as any; const was = P.next;
function* g(): Generator<number> { yield 1; yield 2; }
let calls = 0; P.next = function (v: any) { calls++; return was.call(this, v); };
const out: number[] = []; for (const x of g()) out.push(x); console.log(out.join(), calls); console.log([...g()].join(), calls); g().next(); console.log(calls);
export {};
