// An instance field's initializer runs when an instance is made, not where the class stands: a binding
// declared after the class is initialized by then, and a construction before the declaration is the
// ReferenceError (docs/tdz_design.md, "Instance field initializers").
function name(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    return (e as Error).name;
  }
}

// a module constant the initializer reads, declared after the class
class Config {
  windowMs = shareWindow;
  count = 0;
}
function makeConfig(): Config {
  return new Config();
}
export const shareWindow = 300;

// an early construction, a constant the compiler would fold
class Early {
  v = folded + 1;
}
const earlyFolded = name(() => new Early().v);
const folded = 1;

// an early construction, an object
class EarlyObject {
  v = table.n + 1;
}
const earlyObject = name(() => new EarlyObject().v);
const table = { n: 1 };

// an explicit constructor, a parameter property beside the field
class WithCtor {
  x = later;
  constructor(public y: number) {}
}
const earlyCtor = name(() => new WithCtor(2).x);
const later = 300;

// a base's and a subclass's fields
class Base {
  b = kb;
}
class Derived extends Base {
  d = kd;
}
const kb = 1;
const earlyDerived = name(() => new Derived().d);
const kd = "s";

// a `let` written after the class
class Counter {
  x = n;
}
let n = 1;

// a class and its binding in one function
function inFunction(early: boolean): string {
  class A {
    v = x + 1;
  }
  let r = "";
  if (early) r = name(() => new A().v);
  const x = 10;
  return r + ":" + new A().v;
}

// a closure in an initializer, and initializers that build values
class Builders {
  get = () => k * 2;
  list = [k, k + 1];
  map = new Map<string, number>([[key, k]]);
  obj = { a: k, b: [key] };
}
const k = 21;
const key = "k";

// a class expression
const Expr = class {
  v = text.length;
};
const text = "abc";

// a class named by an initializer
class Outer {
  inner = new Inner();
}
const earlyInner = name(() => new Outer().inner.n);
class Inner {
  n = 3;
}

// A class without a constructor runs its initializers where it is constructed: a closure of the function
// the class is in that constructs it holds the locals they read (it read an unset local: 1 for 11).
function closureConstructs(): string {
  let x = 10;
  const y = "y";
  class A {
    v = x + 1;
  }
  class B {
    b = x + 1;
  }
  class D extends B {
    d = y + "!";
  }
  class P {
    b = x + 2;
    constructor(public p: number) {}
  }
  class Q extends P {
    d = y + "?";
  }
  class G {
    get = () => x * 2;
  }
  const a = () => new A().v;
  const d = () => {
    const o = new D();
    return o.b + o.d;
  };
  const q = () => {
    const o = new Q(7);
    return o.b + o.d + o.p;
  };
  function declared(): number {
    return new A().v;
  }
  const g = () => new G().get();
  x = 20;
  return [a(), d(), q(), declared(), g()].join(" ");
}

function main(): void {
  console.log(makeConfig().windowMs, makeConfig().count);
  console.log(earlyFolded, new Early().v);
  console.log(earlyObject, new EarlyObject().v);
  console.log(earlyCtor, new WithCtor(2).x, new WithCtor(3).y);
  console.log(earlyDerived, new Derived().b, new Derived().d);
  console.log(new Counter().x);
  n = 5;
  console.log(new Counter().x);
  console.log(inFunction(false), inFunction(true));
  const b = new Builders();
  console.log(b.get(), b.list.join(), b.map.get("k"), b.obj.a, b.obj.b[0]);
  console.log(new Expr().v);
  console.log(earlyInner, new Outer().inner.n);
  console.log(closureConstructs());
}
main();
