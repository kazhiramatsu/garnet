// indexOf and lastIndexOf compare a needle's first units in the search and the rest in line (the runtime
// called memcmp for two bytes): needles of 1 to 20 units, one-byte and two-byte texts, a rest of every
// length class (1, 2-3, 4-7, 8-16, more), matches at the start, in the middle and at the end, and near
// misses that differ in the last unit, the first unit of the rest and a middle unit.
function naiveIndexOf(hay: string, needle: string, from: number): number {
  const start = Math.min(Math.max(0, from), hay.length);
  for (let i = start; i + needle.length <= hay.length; i++) {
    let k = 0;
    while (k < needle.length && hay.charCodeAt(i + k) === needle.charCodeAt(k)) k++;
    if (k === needle.length) return i;
  }
  return -1;
}
function naiveLastIndexOf(hay: string, needle: string, from: number): number {
  // (a negative position is 0: the needle can still match at the start)
  for (let i = Math.min(Math.max(0, from), hay.length - needle.length); i >= 0; i--) {
    let k = 0;
    while (k < needle.length && hay.charCodeAt(i + k) === needle.charCodeAt(k)) k++;
    if (k === needle.length) return i;
  }
  return -1;
}
function alphabet(wide: boolean): string {
  return wide ? "aé😀Zß|語" : "abZxy|q";
}
function build(wide: boolean, n: number, seed: number): string {
  const abc = alphabet(wide);
  let s = "";
  let x = seed;
  while (s.length < n) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    s += abc.charAt(x % abc.length);
  }
  return s.slice(0, n);
}
function mutate(s: string, at: number, wide: boolean): string {
  const c = s.charAt(at) === (wide ? "ß" : "q") ? (wide ? "語" : "x") : (wide ? "ß" : "q");
  return s.slice(0, at) + c + s.slice(at + 1);
}
let checks = 0;
let wrong = 0;
let digest = 0;
function check(hay: string, needle: string, from: number): void {
  const a = hay.indexOf(needle, from);
  const b = hay.lastIndexOf(needle, from);
  checks += 2;
  if (a !== naiveIndexOf(hay, needle, from)) wrong++;
  if (b !== naiveLastIndexOf(hay, needle, from)) wrong++;
  digest = (digest * 31 + a * 7 + b + 2) % 1000003;
}
for (const wide of [false, true]) {
  const hay = build(wide, 180, wide ? 7 : 3);
  for (let len = 1; len <= 20; len++) {
    for (const at of [0, 1, 57, 90, 180 - len]) {
      const needle = hay.slice(at, at + len);
      for (const from of [0, at, at + 1, 90, 179, 400, -5]) check(hay, needle, from);
      // near misses: the last unit, the unit after the first two, a middle unit
      for (const where of [len - 1, Math.min(2, len - 1), len >> 1]) {
        const miss = mutate(needle, where, wide);
        check(hay, miss, 0);
        check(hay, miss, 179);
      }
    }
  }
  // a one-byte needle in a two-byte text and the reverse, a needle longer than the text, the empty needle
  check(hay, "ab", 0);
  check(hay, "Z|", 3);
  check("abZxy|q", hay.slice(0, 9), 0);
  check(hay, "", 5);
  check(hay, hay + "!", 0);
  check(hay, hay, 0);
}
console.log(checks, wrong, digest);
console.log("a😀éZ|a😀éZ|needle😀tailéZ".indexOf("😀é", 3), "a😀éZ|a😀éZ|needle😀tailéZ".lastIndexOf("éZ", 99), "xxabcabcabd".indexOf("abcabd"), "xxabcabcabd".lastIndexOf("abcab"));
