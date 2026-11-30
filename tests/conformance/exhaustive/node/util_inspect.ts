// node:util's inspect with its options (depth, breakLength, compact, maxArrayLength,
// maxStringLength, sorted, showHidden, colors) and format / formatWithOptions, over the runtime's
// formatter: a string quoted as Node picks the quote, the layout console.log uses.
import { format, formatWithOptions, inspect } from "node:util";

const nested = { a: { b: { c: { d: { e: 1 } } } }, list: [1, 2, 3] };
console.log(inspect("it's"), inspect('say "hi"'), inspect("both ' \" `"), inspect("a\nb\x0b\x7f"), inspect(""));
console.log(inspect(nested));
console.log(inspect(nested, { depth: 0 }));
console.log(inspect(nested, { depth: 1 }));
console.log(inspect(nested, { depth: null }));
console.log(inspect(nested, { depth: Infinity }));
console.log(inspect({ alpha: "first value", beta: "second value", gamma: "third value" }, { breakLength: 40 }));
console.log(inspect({ alpha: "first value", beta: "second value", gamma: "third value", delta: 4 }, { breakLength: Infinity }));
console.log(inspect({ a: 1, b: { c: 2 } }, { compact: false }));
console.log(inspect({ a: 1, b: { c: 2 } }, { compact: 1 }));
console.log(inspect({ a: { b: { c: 2 } } }, { compact: 1 }));
console.log(inspect({ a: 1, b: [1, 2], c: "x" }, { compact: true }));
console.log(inspect(Array.from({ length: 10 }, (_, i) => i), { maxArrayLength: 3 }));
console.log(inspect([1, 2], { maxArrayLength: 0 }), inspect(new Set([1, 2, 3]), { maxArrayLength: 1 }), inspect(new Map([[1, 2], [3, 4]]), { maxArrayLength: 1 }));
console.log(inspect(Array.from({ length: 150 }, (_, i) => i % 10), { maxArrayLength: null }).split("\n").length);
console.log(inspect("x".repeat(30), { maxStringLength: 10 }), inspect(["abcdef"], { maxStringLength: 2 }));
console.log(inspect({ c: 3, a: 1, b: 2 }, { sorted: true }), inspect([3, 1, 2], { sorted: true }));
console.log(inspect([1, 2], { showHidden: true }), inspect({ visible: 1 }, { showHidden: true }));
const hidden = { shown: 1 };
Object.defineProperty(hidden, "secret", { value: 2, enumerable: false });
console.log(inspect(hidden), inspect(hidden, { showHidden: true }));
console.log(JSON.stringify(inspect({ n: 1, s: "s", u: undefined, z: null, b: true, y: Symbol("y") }, { colors: true })));
console.log(JSON.stringify(inspect([new Date(0), () => 1], { colors: true })));
console.log(format("%s=%d %i %f %j %O %% %c", "n", 42.5, "7.9", "1.5", { a: [1] }, { o: 1 }, "css"));
console.log(format("a", "b", 3, { c: true }), format(1, 2), format(), format("%s"), format("%s", "%s", "x"));
console.log(JSON.stringify(formatWithOptions({ colors: true }, "%O and", 5, "str", [true])));
console.log(format("%o", [1, [2]]), format("%s", ["x", ["y"]]));
