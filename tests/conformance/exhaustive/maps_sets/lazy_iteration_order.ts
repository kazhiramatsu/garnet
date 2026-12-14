// Two live iterators, the cursor and console's preview must agree even when
// clear changes the first insertion id or deletion moves an entry.
function main(): void {
  const m = new Map<number, number>([[1, 11], [2, 22], [3, 33]]);
  const a = m.keys();
  const b = m.values();
  console.log(a.next(), a.next(), b.next());
  m.clear();
  m.set(4, 44).set(5, 55).set(6, 66);
  console.log(a, b);
  console.log(a.next(), b.next());
  m.delete(4);
  m.set(4, 404);
  console.log(a.next(), b.next(), a, b);
  for (const key of m.keys()) {
    console.log(key);
    if (key === 6) {
      m.clear();
      m.set(7, 77).set(8, 88);
    }
  }
  console.log(a.next(), a.next(), a.next(), b.next());
  m.set(9, 99);
  console.log(a.next(), b.next(), b.next());

  const s = new Set([1, 2, 3]);
  const c = s.entries();
  console.log(c.next());
  for (const key of s) {
    console.log(key);
    if (key === 2) {
      s.clear();
      s.add(4).add(5).add(6);
    } else if (key === 4) {
      s.delete(5);
      s.delete(4);
      s.add(7);
    }
  }
  console.log(c, c.next(), c.next(), c.next());

  // Trigger compaction after both cursors have started and while holes
  // separate live entries. Reinserted entries come last.
  const big = new Map<number, number>();
  const set = new Set<number>();
  for (let i = 0; i < 200; i++) { big.set(i, i + 1000); set.add(i); }
  const values = big.values();
  const keys = set.keys();
  console.log(values.next(), keys.next());
  let log = "";
  for (const [k, v] of big) {
    if (k === 4) {
      for (let j = 0; j < 190; j += 2) { big.delete(j); set.delete(j); }
      for (let j = 101; j < 121; j += 2) { big.delete(j); set.delete(j); }
      big.set(0, 7);
      set.add(0);
    }
    log += k + "/" + v + " ";
  }
  console.log(log, [...values].join(","), [...keys].join(","));
}
main();
