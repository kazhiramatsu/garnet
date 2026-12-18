// A Symbol read as a property bag: `JSON.stringify({ v: Symbol.match })` looks for the value's own `toJSON`,
// `Object.keys(sym)`, `"x" in Object(sym)`, a write through `any`. A Symbol's cell has the object selector, and
// the property path reads a bag's map out of it before anything tells its kind; the cell stopped short of the
// map's words once the size classes went to 8 bytes, and the lookup read the next cell's header (a fault in
// tests/conformance/exhaustive/regexp/regexp_protocol.ts).
function read(): void {
  const s = Symbol("d");
  const o: any = { a: 1, v: s, w: Symbol.iterator, n: [Symbol.for("k"), 2] };
  console.log(JSON.stringify(o), JSON.stringify([s]), String(JSON.stringify(s)));
  const d = Object.getOwnPropertyDescriptor(Symbol, "match");
  console.log(JSON.stringify(d), typeof d!.value);
  console.log(Object.keys(s as any).length, Object.isFrozen(s), "x" in Object(s), (s as any).foo, (s as any).toJSON);
}
read();
function write(): void {
  const s: any = Symbol("d");
  try { s.x = 1; console.log("no throw", s.x, s.description); } catch (e) { console.log((e as Error).constructor.name, s.description); }
  const r: any = Symbol.for("reg");
  try { r.y = 2; console.log("no throw", r.y, r.description); } catch (e) { console.log((e as Error).constructor.name, r.description); }
}
write();
// (a Symbol is a primitive: frozen, sealed, not extensible, as a number is)
console.log(Object.isFrozen(Symbol("d")), Object.isSealed(Symbol.iterator), Object.isExtensible(Symbol.for("k")), Object.isFrozen(1n), Object.isExtensible(1n));
