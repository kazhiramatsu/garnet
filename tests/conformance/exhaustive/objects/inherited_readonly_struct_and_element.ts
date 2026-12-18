// A write through an object whose prototype is a frozen class instance or a frozen array: the inherited property is
// read-only and a strict assignment throws a TypeError, Reflect.set answers false. The store's walk up the chain
// asked each link's property map only, which has no struct field and no element, and made an own property instead
// (silent, on main before Session 374 as well). Session 374's review.
// an inherited read-only property (a frozen or non-writable class instance as a prototype) blocks a write
class C { x: number; y: string; constructor() { this.x = 1; this.y = "cy"; } }
function tryWrite(tag: string, o: any, k: string, v: unknown): void {
  try { o[k] = v; console.log(tag, "wrote", JSON.stringify(o[k]), Object.prototype.hasOwnProperty.call(o, k)); }
  catch (e) { console.log(tag, (e as Error).constructor.name, JSON.stringify(o[k]), Object.prototype.hasOwnProperty.call(o, k)); }
}
const fz = Object.freeze(new C());
tryWrite("frozen-inst", Object.create(fz), "x", 3);
tryWrite("frozen-inst-y", Object.create(fz), "y", "z");
const fp = Object.freeze({ x: 1 });
tryWrite("frozen-plain", Object.create(fp), "x", 3);
const nw = new C();
Object.defineProperty(nw, "x", { writable: false });
tryWrite("nonwritable-inst", Object.create(nw), "x", 3);
const sealed = Object.seal(new C());
tryWrite("sealed-inst", Object.create(sealed), "x", 3);
const fe: any = new C(); fe.extra = 5; Object.freeze(fe);
tryWrite("frozen-inst-extra", Object.create(fe), "extra", 6);
class D { a: number; constructor() { this.a = 0; } }
const d: any = new D();
Object.setPrototypeOf(d, fz);
tryWrite("inst-over-frozen-inst", d, "x", 4);
const farr = Object.freeze([1, 2, 3]);
tryWrite("frozen-arr-proto", Object.create(farr), "0", 9);



const o1: any = Object.create(fz);
console.log("Reflect.set frozen inst", Reflect.set(o1, "x", 5), o1.x, Object.prototype.hasOwnProperty.call(o1, "x"));
const live = new C();
const o2: any = Object.create(live);
o2.x = 7;
console.log("writable inst", o2.x, live.x, Object.prototype.hasOwnProperty.call(o2, "x"));

const o3: any = Object.create(farr);
try { o3.length = 1; console.log("length wrote", o3.length); } catch (e) { console.log("length", (e as Error).constructor.name); }
console.log("Reflect.set length", Reflect.set(o3, "length", 1), "Reflect.set hole", Reflect.set(Object.create(Object.freeze([1, , 3])), "1", 9));
const sarr = Object.seal([1, 2]);
const o4: any = Object.create(sarr);
o4[0] = 5;
console.log("sealed arr proto", o4[0], sarr[0], Object.prototype.hasOwnProperty.call(o4, "0"));
