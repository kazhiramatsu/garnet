import { Buffer } from "node:buffer";
import { inspect } from "node:util";
console.log(Buffer.from("hello"));
console.log([Buffer.from("hi")], { b: Buffer.alloc(3) }, Buffer.alloc(0));
console.log(Buffer.alloc(60, 1));
console.log(Buffer.from("x").inspect());
const custom = { [inspect.custom]() { return "Custom<1>"; } };
console.log(custom, [custom], { nested: { c: custom } });
const multi = { [inspect.custom]() { return "line1\nline2"; } };
console.log({ a: { m: multi } });
const replaced = { [inspect.custom]() { return { replaced: true }; } };
console.log(replaced);
const self = { v: 1, [inspect.custom]() { return this; } };
console.log(self);
class Money { constructor(private cents: number) {} [inspect.custom](depth: number, options: { stylize: (s: string, t: string) => string; depth: number }, insp: (v: unknown, o?: object) => string) { return `Money(${options.stylize(String(this.cents / 100), "number")}) d=${depth} od=${options.depth} ${insp({ x: [1] })}`; } }
console.log(new Money(1234), { deep: { m: new Money(5) } });
console.dir(custom);
console.log(inspect(custom), inspect(custom, { customInspect: false }));
