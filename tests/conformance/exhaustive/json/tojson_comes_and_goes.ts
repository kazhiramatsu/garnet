// A toJSON put on Object.prototype, Array.prototype or a class's prototype between two texts, and taken away again.
// a toJSON that comes and goes between two texts
const op: any = Object.prototype, ap: any = Array.prototype;
class A { x = 1; }
const show = (): void => console.log(JSON.stringify({ a: [1, { b: 2 }], c: "c" }), JSON.stringify([1, [2]]), JSON.stringify(new A()), JSON.stringify(5), JSON.stringify("s"), JSON.stringify(new Map()), JSON.stringify(Object.create(null)));
show(); show();
op.toJSON = function (this: any) { return "O" + typeof this; }; show(); delete op.toJSON; show();
ap.toJSON = function (this: any) { return this.length; }; show(); show(); delete ap.toJSON; show();
Object.defineProperty(op, "toJSON", { get() { return () => "got"; }, configurable: true }); show(); delete op.toJSON; show();
op.other = 1; show(); op.toJSON = () => 1; show(); delete op.other; show(); delete op.toJSON; show();
op.toJSON = 5; show(); op.toJSON = () => "f"; show(); op.toJSON = undefined; show(); delete op.toJSON; show();
Object.setPrototypeOf(Array.prototype, { toJSON() { return "relinked"; } }); show(); Object.setPrototypeOf(Array.prototype, Object.prototype); show();
(A.prototype as any).toJSON = () => "A"; show(); delete (A.prototype as any).toJSON; show();
let n = 0; const late = { get g() { op.toJSON = () => "late" + n++; return [1]; }, h: [2], i: { j: 1 } }; console.log(JSON.stringify(late)); show(); delete op.toJSON; show();
for (let i = 0; i < 200; i++) op["k" + i] = i; Object.keys(op).length; for (let i = 0; i < 200; i++) Object.defineProperty(op, "k" + i, { enumerable: false }); show(); op.toJSON = () => "many"; show(); delete op.toJSON; show(); for (let i = 0; i < 200; i++) delete op["k" + i]; show(); op.toJSON = () => "few"; show(); delete op.toJSON; show();
export {};
