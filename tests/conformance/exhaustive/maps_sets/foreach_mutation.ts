// Map.prototype.forEach and Set.prototype.forEach over a collection the callback changes: an entry it adds is
// visited, one it deletes is not, and a delete moves nothing of the walk. Until Session 373 the walk was by
// index over the length at the start: a small collection (whose delete closes the gap) skipped the entry after
// a deleted one, and an added entry was never visited. Small collections and ones past the hash index's
// threshold, typed receivers and `any`.
function small(): Map<number, number> {
  return new Map<number, number>([[1, 1], [2, 2], [3, 3], [4, 4]]);
}
function large(n: number): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i < n; i++) m.set(i, i);
  return m;
}

// the callback deletes the entry it is visiting
{
  const m = small();
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(k); m.delete(k); });
  console.log("delete current:", seen.join(), m.size);
}
{
  const m = large(40);
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(k); m.delete(k); });
  console.log("delete current, large:", seen.length, seen[0], seen[39], m.size);
}

// the callback deletes entries before and after the one it is visiting
{
  const m = new Map<number, number>([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(k); if (k === 3) { m.delete(1); m.delete(2); } });
  console.log("delete earlier:", seen.join(), m.size);
}
{
  const m = small();
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(k); if (k === 1) { m.delete(2); m.delete(4); } });
  console.log("delete later:", seen.join(), m.size);
}

// the callback adds entries: each is visited, to the end
{
  const m = new Map<number, number>([[1, 1]]);
  let visits = 0;
  m.forEach((v, k) => { visits++; if (k < 5) m.set(k + 1, v); });
  console.log("add:", visits, [...m.keys()].join());
}
{
  const m = large(40);
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(k); m.delete(k); if (k % 7 === 0) m.set(100 + k, 0); });
  console.log("delete and add, large:", seen.length, seen.slice(40).join(), m.size);
}

// a deleted key set again is a new entry at the end: visited again
{
  const m = small();
  const seen: number[] = [];
  let again = 0;
  m.forEach((v, k) => { seen.push(k); if (k === 2 && again++ < 2) { m.delete(2); m.set(2, 20); } });
  console.log("delete and set again:", seen.join(), [...m].join(";"));
}
{
  const m = new Map<string, number>([["only", 1]]);
  let visits = 0;
  m.forEach((v, k) => { if (visits++ < 3) { m.delete(k); m.set(k, v + 1); } });
  console.log("the last entry set again:", visits, m.get("only"));
}

// clear, then new entries
{
  const m = new Map<number, string>([[1, "a"], [2, "b"], [3, "c"]]);
  let out = "";
  m.forEach((v, k, self) => { out += k + v; if (k === 2) { self.clear(); self.set(9, "z"); } });
  console.log("clear and set:", out, m.size);
}

// values replaced during the walk are read when their entry is reached
{
  const m = small();
  const seen: number[] = [];
  m.forEach((v, k) => { seen.push(v); if (k === 1) m.set(3, 30); });
  console.log("replace a value:", seen.join());
}

// a walk inside a walk of the same collection
{
  const m = new Map<number, number>([[1, 1], [2, 2], [3, 3]]);
  const seen: string[] = [];
  m.forEach((v, k) => {
    m.forEach((v2, k2) => { seen.push(k + ":" + k2); if (k === 1 && k2 === 2) m.delete(3); });
  });
  console.log("nested:", seen.join(" "));
}

// Set
{
  const s = new Set<string>(["a", "b", "c", "d"]);
  const seen: string[] = [];
  s.forEach((v) => { seen.push(v); s.delete(v); });
  console.log("set, delete current:", seen.join(), s.size);
}
{
  const s = new Set<number>([1]);
  let visits = 0;
  s.forEach((v) => { visits++; if (v < 5) s.add(v + 1); });
  console.log("set, add:", visits, [...s].join());
}
{
  const s = new Set<number>();
  for (let i = 0; i < 40; i++) s.add(i);
  const seen: number[] = [];
  s.forEach((v, same, self) => { seen.push(v); if (v % 2 === 0) self.delete(v + 1); if (v === 38) self.add(99); });
  console.log("set, delete the next, large:", seen.join(), s.size, seen.length);
}
{
  const s = new Set<number>([1, 2, 3]);
  const seen: number[] = [];
  s.forEach((v) => { seen.push(v); if (v === 2) { s.clear(); s.add(7); s.add(8); } });
  console.log("set, clear and add:", seen.join(), s.size);
}

// through `any`, and with a `this` argument
{
  const m: any = small();
  const seen: number[] = [];
  m.forEach(function (this: { tag: string }, v: number, k: number) { seen.push(k); m.delete(k); if (k === 4) seen.push(this.tag.length); }, { tag: "xyz" });
  console.log("any:", seen.join(), m.size);
}

// the idiom this broke: remove what a test rejects, in one walk
function prune(m: Map<string, number>, keep: (n: number) => boolean): string {
  m.forEach((v, k) => { if (!keep(v)) m.delete(k); });
  return [...m.keys()].join();
}
console.log("prune:", prune(new Map([["a", 1], ["b", 2], ["c", 3], ["d", 4], ["e", 5], ["f", 6]]), (n) => n % 3 === 0));
console.log("prune all:", prune(new Map([["a", 1], ["b", 2], ["c", 3]]), () => false).length);
