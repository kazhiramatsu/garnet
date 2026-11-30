// console.log's format string (util.format): %s %d %i %f %j %o %O %c and %%, a placeholder left as
// it is once the arguments run out or when it names no conversion, the arguments past the
// placeholders appended as console.log prints them, a first argument that is not a string.
class Foo { x = 1; }
class WithToString { toString() { return "custom"; } }
console.log("%s|%s|%s|%s|%s|%s|%s", 1, -0, "str", undefined, null, true, Symbol("q"));
console.log("%s|%s|%s", { a: { b: 1 } }, [1, [2, [3]]], new Foo());
console.log("%s|%s", new WithToString(), { toString() { return "own"; } });
console.log("%s|%s", new Date(0), new Map([[1, { deep: { er: 1 } }]]));
console.log("%d|%d|%d|%d|%d|%d", 42, "42", "x", {}, -0, 1.5);
console.log("%i|%i|%i|%i|%i", 42.9, "42.9", "x", -0.5, "0x1F");
console.log("%f|%f|%f|%f", "1.5e3", "x", 2, "  3.25abc");
console.log("%j|%j|%j|%j", { a: [1] }, "s", undefined, [new Date(0)]);
const circ: { a: number; self?: unknown } = { a: 1 };
circ.self = circ;
console.log("%j", circ);
console.log("%o|%O", "s", "s");
console.log("%o", [1, 2]);
console.log("%o", { plain: 1 });
console.log("%O", { a: { b: { c: { d: 1 } } } });
console.log("%o", { a: { b: { c: { d: 1 } } } });
console.log("%c styled", "color: red");
console.log("100%%", 1);
console.log("100%%");
console.log("%s %s", "only one");
console.log("%x %s", "a", "b");
console.log("a%", 1);
console.log("%", 1);
console.log("%%s", 1);
console.log("%s", "a", "b", 3, { c: 1 });
console.log(1, "%s", 2);
console.log("%s:%s", "k", "v", "rest", ["r"]);
console.log("no placeholders", "but", "args");
console.log("é%s😀", "→");
console.error("err %d", 7);
console.log("after");
