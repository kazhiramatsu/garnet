// Slice a builder prefix, keep it as a key, then grow the original string.
function slices(unit: string): void {
  let text = "head" + unit.repeat(80);
  const prefix = text;
  let middle = prefix.slice(4);
  for (let i = 0; i < 30; i++) middle = middle.slice(unit.length, -unit.length);
  const keys = new Map<string, number>();
  keys.set(middle, 17);
  text += "longer";
  console.log(middle === unit.repeat(20), keys.get(unit.repeat(20)), prefix.slice(-unit.length),
              middle.length, middle.indexOf("X"), text.slice(-6));
}
slices("aXé");
slices("日X😀");

// Include a trailing empty part, limits on either side of the saved offsets,
// and enough long pieces to allocate during the split.
function matches(item: string, sep: string, n: number): void {
  const text = (item + sep).repeat(n);
  const parts = text.split(sep);
  const limited = text.split(sep, 64);
  const expected = n < 64 ? text : (item + sep).repeat(63) + item;
  console.log(n, parts.length, parts.join(sep) === text, limited.length, limited.join(sep) === expected,
              text.replaceAll(sep, "λ") === (item + "λ").repeat(n),
              text.replaceAll(sep, "") === item.repeat(n),
              text.replace(sep, "#") === item + "#" + (item + sep).repeat(n - 1));
  parts.push("end");
  console.log(parts.shift(), parts.length, parts[parts.length - 1]);
}
for (const n of [3, 63, 64, 65, 130]) {
  matches("word", ",", n);
  matches("a longer piece 😀", "::", n);
  matches("another long piece", "😀é", n);
}

const withTail = "x::".repeat(65) + "tail";
console.log(withTail.split("::", 65).length, withTail.split("::")[65], withTail.replaceAll("::", "").slice(-5));
console.log("ab".repeat(65).replaceAll("ab", "").length, "x".repeat(70).replaceAll("", "+").slice(-5));
console.log("aaaaa".split("aa").join("|"), "aaaaa".replaceAll("aa", "b"));
console.log("a::b::::c".split("::", 3).join("|"), "ab".split("zz").length);
console.log("😀".replaceAll("", ".").charCodeAt(3), "😀".replaceAll("", ".").length);
console.log("a😀b".replace("", "head"), "".replaceAll("", "head"), "abc".replaceAll("", ""));
console.log("aXbXc".replaceAll("X", "long literal run [$&|$$|$`|$'|$1] ends with $"));
console.log("xy".replaceAll("", "<$`|$&|$'>"), "abc".replace("b", "$$$&$$"));

// Callback offsets count UTF-16 units. A dollar in a callback result stays literal.
const calls: number[] = [];
function marker(match: string, at: number, source: string): string {
  calls.push(at);
  return "[" + match + "$&" + source.length + "]";
}
console.log("😀ababab!".replace("ab", marker), "😀ababab!".replaceAll("ab", marker));
console.log("abc".replaceAll("z", marker), "abc".replaceAll("", marker), calls.join(","));
