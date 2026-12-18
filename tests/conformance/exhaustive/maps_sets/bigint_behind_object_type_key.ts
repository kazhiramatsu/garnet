// A BigInt behind a key typed `{}` (which admits every value but undefined and null) or a type parameter
// bounded by it: a key by its value. The typed probe (`ts_map_probe_ref`) took the cell's address for an
// indexed collection and for a small one's filter, so an equal BigInt in another cell was absent.
// a BigInt behind a key typed as an object type ({} admits every non-nullish value)
function lookT<K extends {}>(m: Map<K, number>, s: Set<K>, k: K): string { return m.has(k) + "/" + m.get(k) + "/" + s.has(k); }
function run(n: number): void {
  const m = new Map<{}, number>();
  const s = new Set<{}>();
  for (let i = 0; i < n; i++) { const k: {} = BigInt(i) * 3n; m.set(k, i); s.add(k); }
  const probe: {} = BigInt(2) * 3n;           // equal by value, another cell
  console.log("n=" + n + " direct " + m.has(probe) + "/" + m.get(probe) + "/" + s.has(probe) + " generic " + lookT(m, s, probe) + " sizes " + m.size + "/" + s.size);
  m.set(probe, 100); s.add(probe);
  console.log("n=" + n + " after set: sizes " + m.size + "/" + s.size + " get=" + m.get(probe));
}
run(3);
run(12);
