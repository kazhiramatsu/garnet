// `delete` of object and symbol keys from an indexed Map or Set (8 entries or more), at sizes around the
// index's thresholds and with every kind of key. The delete hashed a reference key by one formula and the
// insertion by another (the address >> 4 against >> 3): it missed every object and symbol key of an indexed
// collection, silently (`m.delete(k)` false, the entry still there: vue's compiler kept a helper it had
// removed, one of eight checksums of benchmarks/real/vue).
class K { id: number; constructor(id: number) { this.id = id; } }
function main(): void {
  const keys: K[] = [];
  const m = new Map<K, number>();
  const s = new Set<K>();
  const wm = new WeakMap<K, number>();
  const ws = new WeakSet<K>();
  for (let i = 0; i < 20; i++) {
    const k = new K(i); keys.push(k); m.set(k, i); s.add(k); wm.set(k, i); ws.add(k);
  }
  let dm = 0, ds = 0, dwm = 0, dws = 0;
  for (let i = 0; i < 20; i += 2) {
    if (m.delete(keys[i])) dm++;
    if (s.delete(keys[i])) ds++;
    if (wm.delete(keys[i])) dwm++;
    if (ws.delete(keys[i])) dws++;
  }
  console.log(dm, ds, dwm, dws, m.size, s.size);
  let hm = 0, hs = 0, hwm = 0, hws = 0;
  for (let i = 0; i < 20; i++) {
    if (m.has(keys[i])) hm++;
    if (s.has(keys[i])) hs++;
    if (wm.has(keys[i])) hwm++;
    if (ws.has(keys[i])) hws++;
  }
  console.log(hm, hs, hwm, hws);
  // functions and symbols as keys
  const fs: (() => number)[] = [];
  const syms: symbol[] = [];
  const mf = new Map<() => number, number>();
  const ss = new Set<symbol>();
  for (let i = 0; i < 20; i++) { const f = () => i; fs.push(f); mf.set(f, i); const y = Symbol("s" + i); syms.push(y); ss.add(y); }
  let df = 0, dy = 0;
  for (let i = 0; i < 20; i += 2) { if (mf.delete(fs[i])) df++; if (ss.delete(syms[i])) dy++; }
  console.log(df, dy, mf.size, ss.size);
  // untyped route
  const am: any = new Map(); const as: any = new Set();
  const objs: any[] = [];
  for (let i = 0; i < 20; i++) { const o = { i }; objs.push(o); am.set(o, i); as.add(o); }
  let da = 0, db = 0;
  for (let i = 0; i < 20; i += 2) { if (am.delete(objs[i])) da++; if (as.delete(objs[i])) db++; }
  console.log(da, db, am.size, as.size);
}
main();

function symbols(): void {
  const out: string[] = [];
  for (let n = 1; n <= 40; n++) {
    const keys: symbol[] = []; for (let i = 0; i < n; i++) keys.push(Symbol(""));
    const m = new Map<symbol, number>();
    for (const k of keys) m.set(k, 1);
    let bad = 0;
    for (let d = 0; d < n; d++) {
      const before = m.size; const r = m.delete(keys[d]);
      if (!r || m.size !== before - 1 || m.has(keys[d])) bad++;
      m.set(keys[d], 2);
    }
    out.push(n + ":" + bad);
  }
  console.log(out.join(" "));
}
symbols();
function mixed(): void {
  const out: string[] = [];
  const mk = [(i: number): any => Symbol(""), (i: number): any => "k" + i, (i: number): any => i, (i: number): any => ({ i }), (i: number): any => i + 0.5, (i: number): any => "a_rather_long_string_key_number_" + i];
  for (let t = 0; t < mk.length; t++) {
    for (const n of [3, 4, 5, 8, 9, 12, 16, 17, 33, 100]) {
      const keys: any[] = []; for (let i = 0; i < n; i++) keys.push(mk[t](i));
      const m = new Map<any, number>(); const s = new Set<any>();
      for (const k of keys) { m.set(k, 1); s.add(k); }
      let bad = 0;
      for (let d = 0; d < n; d++) {
        const b1 = m.size, b2 = s.size;
        if (!m.delete(keys[d]) || m.size !== b1 - 1 || m.has(keys[d])) bad++;
        if (!s.delete(keys[d]) || s.size !== b2 - 1 || s.has(keys[d])) bad++;
        if (d % 2) { m.set(keys[d], 2); s.add(keys[d]); }
      }
      out.push(t + "/" + n + ":" + bad + ":" + m.size + ":" + s.size + ":" + [...m.keys()].length);
    }
  }
  console.log(out.join(" "));
}
mixed();
