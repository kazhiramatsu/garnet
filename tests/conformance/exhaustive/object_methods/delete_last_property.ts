// Deleting the property an object got last gives the object back the layout it had before. What every reader, writer and
// walk sees afterwards is an object that never had the property.
const read = (o: any): any => o.k, write = (o: any, v: any): void => { o.k = v; };
const show = (o: any): string => JSON.stringify(o) + " " + Object.keys(o).join() + " " + ("k" in o) + " " + String(read(o));
const made: (() => any)[] = [
  () => ({}), () => ({ a: 1 }), () => ({ a: 1, b: "x", c: null }), () => JSON.parse('{"a":1,"b":2,"c":3}'), () => Object.create(null),
  () => { const o: any = {}; for (let i = 0; i < 5; i++) o["p" + i] = i; return o; },
  () => { const o: any = { z: 0 }; for (let i = 0; i < 30; i++) o["q" + i] = i; return o; },
  () => Object.create({ k: "inherited" }), () => [1, 2], () => function named() { return 0; }, () => new (class { a = 1; b = 2; })(),
];
for (const make of made) {
  const o = make(), row: any[] = [];
  for (let i = 0; i < 12; i++) {
    write(o, i % 3 ? "v" + i : i); row.push(read(o));
    row.push(delete o.k, String(read(o)), "k" in o);
    if (i === 5) { o.k = 1; o.after = 2; delete o.k; row.push(Object.keys(o).length, o.after, delete o.after); }
  }
  console.log(row.join(" "), typeof o === "function" ? Object.keys(o).length : show(o));
}

// the same names again and again, and other names each time (a set of ids)
const again: any = { base: 1 }; let sum = 0;
for (let i = 0; i < 500; i++) { again.tmp = i; sum += again.tmp + again.base; delete again.tmp; }
const set: any = {}; let there = 0;
for (let i = 0; i < 500; i++) { set["id" + i] = i; if (set["id" + i] === i) there++; delete set["id" + i]; if (set["id" + i] === undefined) there++; }
set.x = 1; set.y = 2; delete set.y; set.z = 3;
console.log(sum, there, Object.keys(again).join(), JSON.stringify(set));
// one after the other from the end, then from the front
const pile: any = {}; for (let i = 0; i < 40; i++) pile["n" + i] = i;
for (let i = 39; i > 20; i--) delete pile["n" + i];
pile.top = "t"; delete pile.n0; delete pile.top; pile.n0 = "back";
console.log(Object.keys(pile).join(), pile.n20, pile.n21, pile.n0);

// attributes, accessors, symbols, integrity
const sym = Symbol("s"), attr: any = { a: 1 };
Object.defineProperty(attr, "hid", { value: 1, configurable: true }); console.log(delete attr.hid, attr.hid);
Object.defineProperty(attr, "get", { get() { return "g"; }, configurable: true, enumerable: true }); console.log(attr.get, delete attr.get, attr.get);
Object.defineProperty(attr, "fix", { value: 2, writable: true }); try { delete attr.fix; } catch (e) { console.log((e as Error).name, attr.fix); }
const sy: any = { a: 1 }; sy[sym] = 2; console.log(delete sy[sym], sy[sym], Object.getOwnPropertySymbols(sy).length);
const shut: any = { a: 1, b: 2 }; Object.preventExtensions(shut); console.log(delete shut.b, Object.isExtensible(shut));
try { shut.b = 3; } catch (e) { console.log((e as Error).name, "b" in shut); }
// a prototype loses its last property: its heirs read what lies behind it
const top0: any = { k: "top" }, mid: any = Object.create(top0); mid.a = 1; mid.k = "mid"; const heir: any = Object.create(mid); heir.own = 1;
const heard: any[] = [];
for (let i = 0; i < 6; i++) { heard.push(read(heir)); delete mid.k; heard.push(read(heir)); mid.k = "mid" + i; }
console.log(heard.join(" "));
// a walk during which the last property goes
const walk: any = { a: 1, b: 2, c: 3 }, met: string[] = [];
for (const k in walk) { met.push(k); if (k === "a") delete walk.c; if (k === "b") walk.d = 4; }
console.log(met.join(), Object.keys(walk).join());
// a site that settled while the property was there
const settled: any[] = []; for (let i = 0; i < 8; i++) { const o: any = { left: i, right: i + 1 }; o["extra" + i] = i; if (i & 1) delete o["extra" + i]; settled.push(o); }
let total = 0; for (let i = 0; i < 4000; i++) { const o = settled[i & 7]; total += o.left + o.right; o.left += 1; if (o["extra" + (i & 7)] !== (i & 1 ? undefined : i & 7)) total += 1e9; }
console.log(total);
// what the object held is let go, what it holds is kept
let good = 0; const held: any[] = [];
for (let i = 0; i < 4000; i++) { const o: any = { keep: { i } }; o.drop = { big: "x".repeat(20) + i }; delete o.drop; o.next = { i: i + 1 }; held.push(o); if (held.length > 200) held.shift(); }
for (const o of held) if (o.keep.i + 1 === o.next.i && o.drop === undefined) good++;
console.log(good);
