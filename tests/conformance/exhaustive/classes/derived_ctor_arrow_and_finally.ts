// B5/B6: Derived class constructors calling super() via arrows or inside finally,
// return-override ordering across try/catch/finally, and lexical super() double-call check.

// 1. return in try, super() in finally
class C1 extends class {} {
  constructor() {
    try {
      return;
    } finally {
      super();
    }
  }
}
console.log("c1:", typeof new C1());

// 2. return in catch, super() in finally
class C2 extends class {} {
  constructor() {
    try {
      throw new Error("x");
    } catch {
      return;
    } finally {
      super();
    }
  }
}
console.log("c2:", typeof new C2());

// 3. return in try, super() via arrow in finally
class C3 extends class {} {
  constructor() {
    const f = () => super();
    try {
      return;
    } finally {
      f();
    }
  }
}
console.log("c3:", typeof new C3());

// 4. return primitive in try: TypeError is NOT caught by catch
class C4 extends class {} {
  constructor() {
    const f = () => super();
    try {
      return 0 as any;
    } catch {
      f();
    }
  }
}
try {
  new C4();
  console.log("c4:no-throw");
} catch (e: any) {
  console.log("c4:", e.name);
}

// 5. arrow calling super() after super() already ran: base runs twice, then ReferenceError
let baseCount = 0;
class Base {
  constructor() {
    baseCount++;
  }
}
class C5 extends Base {
  af: () => void;
  constructor() {
    super();
    this.af = () => {
      super();
    };
  }
}
const c5 = new C5();
try {
  c5.af();
  console.log("c5:no-throw");
} catch (e: any) {
  console.log("c5:", e.name, baseCount);
}

// 6. arrow reading `this` before vs after super()
class C6 extends class {} {
  tag = 42;
  constructor() {
    const readThis = () => this;
    try {
      readThis();
      console.log("c6-before:no-throw");
    } catch (e: any) {
      console.log("c6-before:", e.name);
    }
    super();
    console.log("c6-after:", (readThis() as any).tag);
  }
}
new C6();
