// A Map or Set that was cleared or compacted under an iterator has an entry in the runtime's iteration
// table, keyed by the cell's address. The entry left with the cell only when the cell's death was visited,
// which a young Map's was not: the next collection made at that address took the dead one's order ids, and
// a `for..of` that deleted an entry visited another twice (and wrote through the dead order array). The
// loop is long enough for an address to come back; `kindA` / `setA` make the entries, `kindB` / `setB`
// would see them.
function kindA(): number {
  const m = new Map<number, number>();
  m.set(1, 1); m.set(2, 2); m.set(3, 3);
  let t = 0;
  for (const [k, v] of m) t += v + k;
  m.clear();
  m.set(1, 1); m.set(2, 2); m.set(3, 3);
  m.delete(2);
  return t + m.size;
}
function kindB(): number {
  const m = new Map<number, number>();
  m.set(1, 1); m.set(2, 2); m.set(3, 3);
  let t = 0;
  for (const [k, v] of m) {
    if (k === 1) m.delete(2);
    t += v;
  }
  return t;
}
function setA(): number {
  const s = new Set<string>();
  s.add("a"); s.add("b"); s.add("c");
  let t = 0;
  for (const x of s) t += x.length;
  s.clear();
  s.add("a"); s.add("b"); s.add("c");
  s.delete("b");
  return t + s.size;
}
function setB(): string {
  const s = new Set<string>();
  s.add("a"); s.add("b"); s.add("c");
  let t = "";
  for (const x of s) {
    if (x === "a") s.delete("b");
    t += x;
  }
  return t;
}
function main(): void {
  let badMap = 0, badSet = 0, sink = 0;
  for (let i = 0; i < 150000; i++) {
    sink += kindA();
    if (kindB() !== 4) badMap++;
    sink += setA();
    if (setB() !== "ac") badSet++;
  }
  console.log("bad map iterations:", badMap, "bad set iterations:", badSet, sink);
}
main();
