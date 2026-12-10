// @ts-nocheck
// `base[key] op= v`, `base[key]++`, `base[key] ??= v` with a null or undefined base: the read's ToObject of the base is
// the TypeError, before the key's conversion and the right-hand side (Session 371, test262
// language/expressions/compound-assignment/S11.13.2_A7.*_T1/T2; the key is converted once since this session).
const key = { toString() { throw new RangeError("key converted"); } };
const rhs = () => { throw new SyntaxError("rhs evaluated"); };
for (const base of [null, undefined]) {
  for (const f of [() => { base[key] ^= rhs(); }, () => { base[key] += rhs(); }, () => { base[key]++; }, () => { --base[key]; },
                   () => { base[key] ??= rhs(); }, () => { base[key] ||= rhs(); }, () => { base[key] &&= rhs(); }]) {
    try { f(); console.log("no throw"); } catch (e) { console.log(e.constructor.name); }
  }
}
const o = {};
let n = 0;
const k2 = { toString() { n++; return "p"; } };
o[k2] = 1;
o[k2] = o[k2] + 1;
console.log(n, o.p);
