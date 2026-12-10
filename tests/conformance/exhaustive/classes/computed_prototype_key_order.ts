// B11: computed prototype member names interleaved with named methods preserve definition order
// in Object.getOwnPropertyNames(C.prototype) and key evaluation side effects.
const order: string[] = [];
const k1 = {
  toString() {
    order.push("k1");
    return "b";
  },
};
const k2 = {
  toString() {
    order.push("k2");
    return "d";
  },
};

class C {
  a() { return "A"; }
  [k1 as unknown as string]() { return "B"; }
  c() { return "C"; }
  [k2 as unknown as string]() { return "D"; }
}

const inst: any = new C();
console.log("order:", order.join(","));
console.log("calls:", inst.a(), inst.b(), inst.c(), inst.d());
console.log("keys:", Object.getOwnPropertyNames(C.prototype).join(","));
console.log("enum:", Object.keys(C.prototype).length);
export {};
