// @oracle esnext
function observe(label: string, run: () => unknown): void {
  try { console.log(label, run()); } catch (err) { console.log(label, (err as Error).name); }
}
function viaArrow(): number { return addOne(4); }
function viaBuiltin(): boolean { return isArray([]); }
function viaPrototype(): string { return toStr.call([]); }
function construct(): number { return new Late().n; }
function testClass(value: unknown): boolean { return value instanceof Late; }

observe("early arrow", viaArrow);
observe("early builtin", viaBuiltin);
observe("early prototype", viaPrototype);
observe("early new", construct);
observe("early instanceof", () => testClass({}));
const addOne = (n: number): number => n + 1;
const isArray = Array.isArray;
const toStr = Object.prototype.toString;
class Late { n = 7; }
observe("late arrow", viaArrow);
observe("late builtin", viaBuiltin);
observe("late prototype", viaPrototype);
observe("late new", construct);
observe("late instanceof", () => testClass(new Late()));

try {
  // The returning constructor makes Sub evaluate its heritage at run time.
  // @ts-expect-error The heritage expression reads Base in its temporal dead zone.
  class Sub extends Base { constructor() { super(); return {}; } }
  class Base {}
  // The heritage read alone makes this cross-function check necessary in the IR.
  function isBase(value: unknown): boolean { return value instanceof Base; }
  console.log("extends", isBase(new Sub()));
} catch (err) { console.log("extends", (err as Error).name); }

// The default is the only early invocation of this helper.
function fromDefault(): number { return new AfterDefault().value; }
const { missing = observe("early default", fromDefault) } = {} as { missing?: void };
class AfterDefault { value = 9; }
observe("late default", fromDefault);

const safeArrow = (n: number): number => n + 2;
const safeBuiltin = Array.isArray;
const safeProto = Object.prototype.toString;
class Safe {}
function isSafe(value: unknown): boolean { return value instanceof Safe; }
function safeCalls(): void {
  console.log("safe", safeArrow(3), safeBuiltin([]), safeProto.call({}), isSafe(new Safe()));
}
safeCalls();

class WithStatic { static field = makeSelf(false); }
function makeSelf(read: boolean): WithStatic | undefined { return read ? new WithStatic() : undefined; }
console.log("static", WithStatic.field, makeSelf(true) instanceof WithStatic);
export {};
