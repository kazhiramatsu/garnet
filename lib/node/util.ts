import { host } from "./host";
// node:util: format and inspect over the runtime's console formatter, promisify
// and callbackify, inherits, deprecate, debuglog, the type predicates and the
// legacy is* functions.
import { invalidArgType } from "./errors";
import { isDeepEqual, isRegExpValue } from "./internal/comparisons";
import process from "./process";

export interface InspectOptions { depth?: number | null; colors?: boolean; compact?: boolean | number; breakLength?: number; showHidden?: boolean; sorted?: boolean; getters?: boolean; maxArrayLength?: number | null; maxStringLength?: number | null; customInspect?: boolean; showProxy?: boolean; numericSeparator?: boolean }
const kInspectCustom: unique symbol = Symbol.for("nodejs.util.inspect.custom") as unknown as typeof kInspectCustom;
function inspectImpl(value: unknown, options?: InspectOptions): string { return host.inspect(value, options); }
/** util.inspect: the runtime's formatter (runtime/inspect.c), Node's layout and options; and
 *  inspect.custom: the symbol under which an object offers its own text (the formatter calls it). */
export const inspect: typeof inspectImpl & { custom: typeof kInspectCustom } = inspectImpl as typeof inspectImpl & { custom: typeof kInspectCustom };
inspect.custom = kInspectCustom;
/** util.format: console.log's text for the arguments (the placeholders of a first string). */
export function format(...args: unknown[]): string { return host.format(args); }
export function formatWithOptions(options: InspectOptions, ...args: unknown[]): string { return host.format(args, options); }

const kCustomPromisified: unique symbol = Symbol.for("nodejs.util.promisify.custom") as unknown as typeof kCustomPromisified;
function promisifyImpl<T>(fn: (...args: any[]) => void): (...args: any[]) => Promise<T> {
  if (typeof fn !== "function") throw invalidArgType("original", "of type function", fn);
  const custom = (fn as unknown as { [key: symbol]: unknown })[kCustomPromisified];
  if (typeof custom === "function") return custom as (...args: any[]) => Promise<T>;
  return function (this: unknown, ...args: any[]): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      fn.call(this, ...args, (err: unknown, ...values: unknown[]) => {
        if (err) reject(err);
        else resolve((values.length > 1 ? values : values[0]) as T);
      });
    });
  };
}
/** promisify(fn), and promisify.custom: the symbol under which a function offers its own promise form. */
export const promisify: typeof promisifyImpl & { custom: typeof kCustomPromisified } = promisifyImpl as typeof promisifyImpl & { custom: typeof kCustomPromisified };
promisify.custom = kCustomPromisified;
export function callbackify(fn: (...args: any[]) => Promise<unknown>): (...args: any[]) => void {
  if (typeof fn !== "function") throw invalidArgType("original", "of type function", fn);
  return function (this: unknown, ...args: any[]): void {
    const cb = args.pop() as (err: unknown, value?: unknown) => void;
    if (typeof cb !== "function") throw invalidArgType("last argument", "of type function", cb);
    fn.apply(this, args).then(
      (value) => { Promise.resolve().then(() => cb(null, value)); },
      (reason) => { Promise.resolve().then(() => cb(reason === null || reason === undefined ? new Error("Promise was rejected with a falsy value") : reason)); });
  };
}
export function inherits(ctor: Function & { super_?: unknown }, superCtor: Function): void {
  if (typeof ctor !== "function") throw invalidArgType("ctor", "of type function", ctor);
  if (typeof superCtor !== "function") throw invalidArgType("superCtor", "of type function", superCtor);
  ctor.super_ = superCtor;
  host.relink(ctor.prototype as object, superCtor.prototype as object);   // a garnet class's prototype is refused (a TypeError)
}
const deprecations = new Set<string>();
export function deprecate<F extends (...args: any[]) => any>(fn: F, msg: string, code?: string): F {
  let warned = false;
  const wrapped = function (this: unknown, ...args: any[]): any {
    if (!warned) {
      warned = true;
      if (code === undefined || !deprecations.has(code)) {
        if (code !== undefined) deprecations.add(code);
        process.emitWarning(msg, "DeprecationWarning", code);
      }
    }
    return fn.apply(this, args);
  };
  return wrapped as unknown as F;
}
export function debuglog(section: string): (...args: unknown[]) => void {
  const env = process.env.NODE_DEBUG;
  const upper = section.toUpperCase();
  const enabled = env !== undefined && env.split(",").some((s) => s.trim().toUpperCase() === upper || s.trim() === "*");
  if (!enabled) return () => {};
  return (...args: unknown[]) => { process.stderr.write(upper + " " + process.pid + ": " + format(...args) + "\n"); };
}
export function isDeepStrictEqual(a: unknown, b: unknown): boolean { return isDeepEqual(a, b, true); }
export function stripVTControlCharacters(s: string): string {
  return s.replace(/[\u001B\u009B][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[-a-zA-Z\d/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-ntqry=><~]))/g, "");
}
export const types = {
  isDate(v: unknown): v is Date { return v instanceof Date; },
  isRegExp(v: unknown): v is RegExp { return isRegExpValue(v); },
  isPromise(v: unknown): v is Promise<unknown> { return v instanceof Promise; },
  isMap(v: unknown): v is Map<unknown, unknown> { return v instanceof Map; },
  isSet(v: unknown): v is Set<unknown> { return v instanceof Set; },
  isWeakMap(v: unknown): v is WeakMap<object, unknown> { return v instanceof WeakMap; },
  isWeakSet(v: unknown): v is WeakSet<object> { return v instanceof WeakSet; },
  isArrayBuffer(v: unknown): v is ArrayBuffer { return v instanceof ArrayBuffer; },
  isAnyArrayBuffer(v: unknown): v is ArrayBuffer { return v instanceof ArrayBuffer || v instanceof SharedArrayBuffer; },
  isTypedArray(v: unknown): boolean { return ArrayBuffer.isView(v); },   // garnet has no DataView
  isUint8Array(v: unknown): v is Uint8Array { return v instanceof Uint8Array; },
  isArrayBufferView(v: unknown): boolean { return ArrayBuffer.isView(v); },
  isNativeError(v: unknown): v is Error { return v instanceof Error; },
  isBoxedPrimitive(_v: unknown): boolean { return false; },
  isProxy(_v: unknown): boolean { return false; },
  isAsyncFunction(v: unknown): boolean { return typeof v === "function" && (v as { constructor: { name: string } }).constructor.name === "AsyncFunction"; },
  isGeneratorFunction(v: unknown): boolean { return typeof v === "function" && (v as { constructor: { name: string } }).constructor.name === "GeneratorFunction"; },
  isGeneratorObject(v: unknown): boolean { return typeof v === "object" && v !== null && typeof (v as { next?: unknown }).next === "function" && typeof (v as { throw?: unknown }).throw === "function"; },
};
const util = { inspect, format, formatWithOptions, promisify, callbackify, inherits, deprecate, debuglog, isDeepStrictEqual,
  stripVTControlCharacters, types };
export default util;
