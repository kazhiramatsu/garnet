// @ts-nocheck
// A module's top-level `this` is undefined, after a top-level `await` too: the module's coroutine wrote nothing for it,
// and after its first suspension the frame's zero word was read (test262 language/module-code/top-level-await/syntax:
// a fault under representation 1, the number 0 before it). Exported bindings, blocks and loops over it.
const a = await 1;
const b = await this;
console.log(a, b, typeof this, this === undefined);
export let x = await this;
export const y = await this;
console.log(x === undefined, y === undefined);
if (true) { const z = await this; console.log("block", z); }
for (const v of [await this, this]) console.log("for-of", v);
for await (const v of [this]) console.log("for-await", v);
try { console.log("try", await this); } finally { console.log("finally", this); }
console.log(typeof (await this), `${this}`);
