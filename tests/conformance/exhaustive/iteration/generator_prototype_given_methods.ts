// A method put on the prototype that a generator function's objects have.
function* g(): Generator<number> { yield 1; yield 2; }
(g as any).prototype.next = function () { return { value: 9, done: !(this.n = (this.n ?? 3) - 1) }; };
const out: number[] = []; for (const x of g()) out.push(x); console.log(out.join(), [...g()].join(), g().next().value);
function* h(): Generator<number> { try { yield 1; yield 2; } finally { console.log("fin"); } }
(h as any).prototype.return = function () { console.log("own return"); return { value: 0, done: true }; };
for (const x of h()) { console.log(x); break; }
const [first] = h(); console.log(first);
async function* a(): AsyncGenerator<number> { yield 1; yield 2; }
(a as any).prototype.next = async function () { return { value: 7, done: !(this.n = (this.n ?? 3) - 1) }; };
function* k(): Generator<number> { const r = yield* g(); console.log("r", r); }
console.log([...k()].join(), Array.from(g()).join(), new Set(g()).size, Math.max(...g()));
(async () => { const o: number[] = []; for await (const x of a()) o.push(x); console.log(o.join(), (await a().next()).value); })();
export {};
