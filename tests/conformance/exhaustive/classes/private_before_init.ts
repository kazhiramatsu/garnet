// B2 & B3: private methods/accessors are not installed until super() returns, and private fields
// cannot be read or written before their own initializer runs.
function expectTypeError(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`${label}:NO_THROW`);
  } catch (e) {
    console.log(`${label}:${(e as Error).name}`);
  }
}

// B2: base constructor calls overridden method before derived brand is installed
class BaseCtor {
  constructor() {
    this.probe();
  }
  probe(): void {}
}
class DerivedMethod extends BaseCtor {
  probe(): void { this.#m(); }
  #m(): number { return 42; }
  callAfter(): number { return this.#m(); }
}
class DerivedGetter extends BaseCtor {
  probe(): void { void this.#g; }
  get #g(): number { return 7; }
}
class DerivedSetter extends BaseCtor {
  probe(): void { this.#s = 1; }
  set #s(_v: number) {}
}
expectTypeError("b2-ctor-method", () => { new DerivedMethod(); });
expectTypeError("b2-ctor-getter", () => { new DerivedGetter(); });
expectTypeError("b2-ctor-setter", () => { new DerivedSetter(); });

// B2: base field initializer calls overridden method before derived brand is installed
class BaseField {
  x = this.probe();
  probe(): number { return 0; }
}
class DerivedFieldMethod extends BaseField {
  probe(): number { return this.#m(); }
  #m(): number { return 99; }
}
expectTypeError("b2-field-method", () => { new DerivedFieldMethod(); });

// B2: after super() returns, brand IS installed and #m in this is true
class BaseOk {
  seenBefore = false;
  constructor() {
    this.seenBefore = this.hasBrand();
  }
  hasBrand(): boolean { return false; }
}
class DerivedOk extends BaseOk {
  hasBrand(): boolean { return #m in this; }
  #m(): string { return "ok"; }
  call(): string { return this.#m(); }
}
const ok = new DerivedOk();
console.log("b2-ok:", ok.seenBefore, ok.hasBrand(), ok.call());

// B3: reading or writing a private field before its own initializer runs throws TypeError
class ForwardGet {
  y = this.#x;
  #x = 10;
}
class ForwardSet {
  y = (this.#x = 10);
  #x: number | undefined;
}
class SelfInit {
  #x: unknown = this.#x;
}
class ValidOrder {
  #x: number | undefined;
  y = this.#x;
  getX() { return this.#x; }
}
expectTypeError("b3-get", () => { new ForwardGet(); });
expectTypeError("b3-set", () => { new ForwardSet(); });
expectTypeError("b3-self", () => { new SelfInit(); });
const valid = new ValidOrder();
console.log("b3-valid:", valid.y, valid.getX());
export {};
