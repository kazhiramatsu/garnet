// B1: Each evaluation of a class inside a function or loop must mint distinct
// private names, brands, and private method closures.

function makeInstanceClass() {
  return class C {
    #x = 1;
    #v = 10;
    #m() {
      return this.#x + this.#v;
    }
    get #g() {
      return this.#v;
    }
    set #g(val: number) {
      this.#v = val;
    }
    readField(o: any) {
      return o.#x;
    }
    writeField(o: any, val: number) {
      o.#x = val;
    }
    callMethod(o: any) {
      return o.#m();
    }
    getMethod() {
      return this.#m;
    }
    readGetter(o: any) {
      return o.#g;
    }
    writeSetter(o: any, val: number) {
      o.#g = val;
    }
    hasField(o: any) {
      return #x in o;
    }
    hasMethod(o: any) {
      return #m in o;
    }
  };
}

const C1 = makeInstanceClass();
const C2 = makeInstanceClass();
const c1 = new C1();
const c2 = new C2();

c1.writeField(c1, 5);
c1.writeSetter(c1, 20);
console.log("inst-ok:", c1.readField(c1), c1.readGetter(c1), c1.callMethod(c1));
console.log("inst-in:", c1.hasField(c1), c1.hasField(c2), c1.hasMethod(c1), c1.hasMethod(c2));
console.log("method-diff:", c1.getMethod() !== c2.getMethod());

const crossChecks: [string, () => void][] = [
  ["readField", () => c1.readField(c2)],
  ["writeField", () => c1.writeField(c2, 9)],
  ["callMethod", () => c1.callMethod(c2)],
  ["readGetter", () => c1.readGetter(c2)],
  ["writeSetter", () => c1.writeSetter(c2, 9)],
];
for (const [label, fn] of crossChecks) {
  try {
    fn();
    console.log(label + ":no-throw");
  } catch (e: any) {
    console.log(label + ":" + e.name);
  }
}

function makeStaticClass() {
  return class S {
    static #f = "ok";
    static #m() {
      return this.#f;
    }
    static get #g() {
      return this.#f + "!";
    }
    static set #g(v: string) {
      this.#f = v;
    }
    static readF(o: any) {
      return o.#f;
    }
    static callM(o: any) {
      return o.#m();
    }
    static readG(o: any) {
      return o.#g;
    }
    static writeG(o: any, v: string) {
      o.#g = v;
    }
  };
}

const S1 = makeStaticClass();
const S2 = makeStaticClass();
S1.writeG(S1, "s1");
console.log("static-ok:", S1.readF(S1), S1.callM(S1), S1.readG(S1));
for (const [label, fn] of [
  ["sReadF", () => S1.readF(S2)],
  ["sCallM", () => S1.callM(S2)],
  ["sReadG", () => S1.readG(S2)],
  ["sWriteG", () => S1.writeG(S2, "bad")],
] as [string, () => void][]) {
  try {
    fn();
    console.log(label + ":no-throw");
  } catch (e: any) {
    console.log(label + ":" + e.name);
  }
}

// Loop evaluation via helper function (note: tsc ES2020 downleveling for V8 hoists
// WeakMap helpers outside bare for-loops, so keep the class inside a function).
const loopObjs: any[] = [];
for (let i = 0; i < 2; i++) {
  loopObjs.push((() => {
    class L {
      #k = i;
      get(o: any) {
        return o.#k;
      }
    }
    return new L();
  })());
}
console.log("loop-own:", loopObjs[0].get(loopObjs[0]), loopObjs[1].get(loopObjs[1]));
try {
  loopObjs[0].get(loopObjs[1]);
  console.log("loop-cross:no-throw");
} catch (e: any) {
  console.log("loop-cross:" + e.name);
}
