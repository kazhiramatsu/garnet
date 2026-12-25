// @oracle esnext
// Fields over the properties the Error constructor makes: defined again, enumerable, undefined without a value.
class M extends Error { message!: string; code!: string; constructor(m: string) { super(m); } }
const m = new M("hi"); console.log(m.message === undefined, m.code, Object.keys(m).join(), m instanceof Error);
class N extends Error { declare message: string; constructor(m: string) { super(m); } }
console.log(new N("hi").message);
class A2 { get g(): number { return 1; } m(): number { return 2; } }
class B2 extends A2 { m!: () => number; }
console.log(new B2().m);
class I2 extends TypeError { message = "own"; cause: unknown = 3; }
const i2 = new I2("x"); console.log(i2.message, i2.cause, Object.keys(i2).join(), String(i2));
class J2 extends M { constructor() { super("q"); this.message = "z"; } }
console.log(new J2().message, Object.keys(new J2()).join());
