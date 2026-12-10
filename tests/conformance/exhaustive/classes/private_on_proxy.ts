// B4: Private fields, getters, setters, and methods installed on a Proxy
// live on the Proxy's own [[PrivateElements]] without triggering Proxy traps.

const traps: string[] = [];

class ProxyBase {
  constructor() {
    return new Proxy(this, {
      get(obj: any, prop: any) {
        traps.push("get:" + String(prop));
        return obj[prop];
      },
      set(obj: any, prop: any, val: any) {
        traps.push("set:" + String(prop));
        obj[prop] = val;
        return true;
      },
    });
  }
}

class Test extends ProxyBase {
  #f = 3;
  #val = 10;
  get #g() {
    return this.#val;
  }
  set #g(v: number) {
    this.#val = v * 2;
  }
  #m() {
    return this.#f + this.#g;
  }
  run() {
    const before = this.#m();
    this.#f = 5;
    this.#g = 20;
    const after = this.#m();
    return `${before},${after},${#f in this},${#m in this}`;
  }
}

const t = new Test();
console.log("res:", t.run());
console.log("traps:", traps.join(","));

const foreign = new Proxy({}, {});
try {
  Test.prototype.run.call(foreign);
  console.log("foreign:no-throw");
} catch (e: any) {
  console.log("foreign:" + e.name);
}
