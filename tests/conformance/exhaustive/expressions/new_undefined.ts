// @ts-nocheck
// `new undefined` is a TypeError (undefined is a value, not a constructor), not the ReferenceError of a global the
// environment declares and the runtime lacks (Session 371, test262 language/expressions/new/S11.2.2_A3_T4).
for (const f of [() => new undefined, () => new undefined(), () => { const x = undefined; return new x(); }, () => new null, () => new (void 0)()]) {
  try { f(); console.log("constructed"); } catch (e) { console.log(e.constructor.name); }
}
