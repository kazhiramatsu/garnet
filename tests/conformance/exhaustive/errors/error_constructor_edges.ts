// @ts-nocheck
// The Error constructors (Session 371, test262 built-ins/AggregateError): a message is ToString'd, so a Symbol is a
// TypeError; AggregateError's length is 2; a constructor's `prototype` is not writable (a write is a TypeError in a
// module, and the prototype stays).
const s = Symbol("s");
for (const make of [() => new Error(s), () => new RangeError(s), () => TypeError(s), () => new Error(s, {}), () => new AggregateError([], s)]) {
  try { make(); console.log("made"); } catch (e) { console.log(e.constructor.name); }
}
console.log(new Error(1).message, new TypeError({ toString() { return "t"; } }).message, new Error(undefined).hasOwnProperty("message"));
console.log(AggregateError.length, Error.length, TypeError.length);
for (const C of [Error, TypeError, AggregateError]) {
  const before = C.prototype;
  try { C.prototype = {}; console.log("written"); } catch (e) { console.log(C.name, e.constructor.name, C.prototype === before); }
}
class MyError extends Error {}
try { MyError.prototype = {}; } catch (e) { console.log("MyError", e.constructor.name); }
