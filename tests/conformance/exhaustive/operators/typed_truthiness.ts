// A collection's guarded probe can use a narrowed key. Later uses of the
// same variable must still handle every member of its declared type.
function mixed(x: string | number, keys: Map<string, number>) {
  if (typeof x === "string") console.log(keys.get(x));
  return x ? "yes" : "no";
}
function refs(x: number[] | null | undefined) { return x ? 1 : 0; }
function strs(x: string | null | undefined) { return x ? 1 : 0; }
function bools(x: boolean | null | undefined) { return x ? 1 : 0; }
function same(a: string | null, b: string | null) { return [a === b, a !== b]; }
function label(s: string) {
  switch (s) {
    case "": return 0;
    case "abcde": return 5;
    case "abcdef": return 6;
    case "abcdefg": return 7;
    default: return -1;
  }
}
function main() {
  const keys = new Map<string, number>();
  keys.set("yes", 1);
  console.log(mixed("yes", keys), mixed("", keys), mixed(0, keys), mixed(2, keys));
  console.log(refs([]), refs(null), refs(undefined));
  console.log(bools(true), bools(false), bools(null), bools(undefined));
  console.log(strs(""), strs("long string"), strs(null), strs(undefined));
  for (const s of ["", "abcde", "abcdef", "abcdefg", "abcdefh"]) {
    const dynamic = (" " + s).slice(1);
    console.log(label(dynamic), ...same(dynamic, s), ...same(dynamic, "abcdefg"));
  }
  console.log(...same(null, null), ...same(null, ""));
  for (const n of [0n, 1n]) console.log(n ? "yes" : "no");
}
main();
