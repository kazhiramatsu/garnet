// ArrayBuffer.isView knows a DataView, by what it is and not by its prototype.
const dv = new DataView(new ArrayBuffer(8), 2, 4), u = new Uint8Array(4); dv.setInt16(0, 513);
console.log(ArrayBuffer.isView(dv), ArrayBuffer.isView(u), ArrayBuffer.isView({}), ArrayBuffer.isView(null), ArrayBuffer.isView(new ArrayBuffer(1)), ArrayBuffer.isView(Object.create(dv)), ArrayBuffer.isView(Object.create(DataView.prototype)));
console.log(ArrayBuffer.isView.name, ArrayBuffer.isView.length, Object.keys(ArrayBuffer).length, [dv, u, 1].map((x) => ArrayBuffer.isView(x)).join());
const c = structuredClone(dv); console.log(c instanceof DataView, c.byteLength, c.byteOffset, c.getInt16(0), structuredClone(u).length);
const f = ArrayBuffer.isView; console.log(f(dv), f(u)); const v: unknown = dv; if (ArrayBuffer.isView(v)) console.log(v.byteLength);
export {};
