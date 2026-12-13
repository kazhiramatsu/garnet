// @ts-nocheck
// An array's named properties live in a sidecar whose values the array's word points at
// (docs/cell_header_design.md, H2): the sidecar is made at the first property with room for five values, grows
// as a whole, and becomes a dictionary at a delete. Every count around those sizes, on every kind of array
// (empty, a literal, grown by push, a regexp's result, a template's strings), read back after each step.
const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"];
function dump(arr) {
  return arr.length + "[" + Array.prototype.join.call(arr, ",") + "] " + Object.keys(arr).filter((k) => isNaN(+k)).map((k) => k + "=" + arr[k]).join(" ");
}

// growth: one property at a time across the first payload (five), its first doubling (ten) and the next
for (const make of [() => [], () => [1, 2, 3], () => { const a = []; for (let i = 0; i < 40; i++) a.push(i % 3); return a; }]) {
  const arr = make();
  const seen = [];
  for (let n = 0; n < names.length; n++) {
    arr[names[n]] = n * 10 + 1;
    let ok = true;
    for (let k = 0; k <= n; k++) ok = ok && arr[names[k]] === k * 10 + 1;
    for (let k = n + 1; k < names.length; k++) ok = ok && arr[names[k]] === undefined && !(names[k] in arr);
    seen.push(ok ? Object.keys(arr).length - arr.length : -1);
  }
  console.log(seen.join(","), arr.length, arr[0], arr.m);
}

// reads and writes through one site of arrays with different counts of properties
function span(r) { return r.end - r.pos; }
function bump(r, by) { r.pos += by; r.end += by * 2; return r; }
{
  const lists = [];
  for (let n = 0; n < 9; n++) {
    const a = [n];
    for (let k = 0; k < n; k++) a["x" + k] = k;
    a.pos = n; a.end = n * 3 + 1;
    lists.push(a);
  }
  console.log(lists.map(span).join(","), lists.map((a) => span(bump(a, 2))).join(","), lists.map((a) => Object.keys(a).length).join(","));
}

// a delete makes the map a dictionary: the others stay, in order, and later properties go on
{
  const a = [7, 8];
  for (let n = 0; n < 7; n++) a[names[n]] = n;
  console.log(delete a.c, delete a.zz, dump(a));
  a.c = "back"; a.n = "new";
  console.log(dump(a), "c" in a, a.hasOwnProperty("b"), Object.getOwnPropertyNames(a).join());
  for (const k of ["a", "b", "d", "e", "f", "g", "c", "n"]) delete a[k];
  console.log(dump(a), Object.keys(a).join());
  a.again = 1;
  console.log(dump(a));
}
// a delete of the only property, and of a property of an array that never had one
{
  const a = [1]; a.only = 1; console.log(delete a.only, dump(a)); a.next = 2; console.log(dump(a));
  const b = [2]; console.log(delete b.none, dump(b)); b.first = 3; b.second = 4; console.log(dump(b));
}

// descriptors, accessors and integrity
{
  const a = [1, 2];
  a.plain = 1;
  Object.defineProperty(a, "hidden", { value: 2, enumerable: false, writable: true, configurable: true });
  let reads = 0;
  Object.defineProperty(a, "computed", { get() { reads++; return this.plain * 10; }, set(v) { this.plain = v; }, enumerable: true, configurable: true });
  a.computed = 5;
  console.log(dump(a), a.hidden, a.computed, reads, JSON.stringify(Object.getOwnPropertyDescriptor(a, "hidden")), JSON.stringify(a));
  for (let n = 0; n < 8; n++) a["more" + n] = n;
  console.log(a.hidden, a.computed, a.more7, Object.keys(a).length);
  const frozen = Object.freeze(Object.assign([1], { p: 1, q: 2 }));
  let threw = "";
  try { frozen.p = 9; } catch (e) { threw += e.constructor.name; }
  try { frozen.r = 9; } catch (e) { threw += " " + e.constructor.name; }
  try { delete frozen.q; } catch (e) { threw += " " + e.constructor.name; }
  console.log(dump(frozen), threw, Object.isFrozen(frozen));
  const sealed = Object.seal(Object.assign([1], { p: 1 }));
  sealed.p = 2;
  try { sealed.s = 1; } catch (e) { console.log(e.constructor.name, dump(sealed), Object.isSealed(sealed)); }
}

// the arrays the runtime gives properties to: a regexp's result (three, four with indices), a template's strings
{
  const m = /b(c)(?<tail>d)?/.exec("abcd");
  console.log(m.index, m.input, m.groups.tail, m.length, Object.keys(m).join());
  m.extra = 1; m.more = 2; m.again = 3;
  console.log(m.index, m.input, m.extra, m.more, m.again, Object.keys(m).join());
  const d = /b(c)/d.exec("abcd");
  console.log(d.index, d.indices.length, d.indices[1].join(), Object.keys(d).join());
  d.fifth = 5; d.sixth = 6;
  console.log(d.index, d.input, d.fifth, d.sixth, delete d.groups, Object.keys(d).join());
  const all = [..."a1b22c333".matchAll(/[a-z](\d+)/g)].map((x) => x.index + ":" + x[1] + ":" + x.input.length);
  console.log(all.join(" "), "x-y".split("-").length, "abc".match(/z/), "abc".match(/b/g).index);
  const tag = (strings, ...values) => strings.raw.join("|") + "/" + strings.length + "/" + values.join();
  console.log(tag`a${1}b\n${2}c`, Object.getOwnPropertyNames((s => s)`x`.raw).join());
}

// copies see the elements, not the properties; the properties stay with their array
{
  const a = Object.assign([1, 2, 3], { tag: "t", n: 1 });
  const copies = [a.slice(), [...a], Array.from(a), a.map((x) => x), a.filter(() => true), a.concat([4])];
  console.log(copies.map((c) => c.length + ":" + ("tag" in c)).join(" "), dump(a));
  const spread = { ...a };
  console.log(Object.keys(spread).join(), Object.entries(a).length, JSON.stringify(Object.assign({}, a)));
  a.length = 1; a.push(9);
  console.log(dump(a));
  let order = "";
  for (const k in a) order += k + " ";
  console.log(order);
}

// many arrays kept and dropped across collections, their properties the only reference to young objects
{
  const keep = [];
  let sum = 0;
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < 400; i++) {
      const a = [i, round];
      a.owner = { id: i + round };
      if (i % 3 === 0) { a.p1 = [i]; a.p2 = "s" + i; a.p3 = i; a.p4 = { deep: { i } }; a.p5 = i; a.p6 = [round]; }
      if (i % 7 === 0) delete a.owner;
      if (i % 50 === 0) keep.push(a);
    }
    if (round % 10 === 9) keep.splice(0, keep.length >> 1);
  }
  for (const a of keep) sum += (a.owner ? a.owner.id : -1) + (a.p4 ? a.p4.deep.i + a.p1[0] + a.p6[0] + a.p2.length : 0);
  console.log(keep.length, sum);
}
