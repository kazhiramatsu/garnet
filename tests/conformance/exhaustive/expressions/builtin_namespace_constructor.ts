// @ts-nocheck
// A built-in constructor's or namespace's inherited `constructor` read as a value (Session 371, test262
// language/expressions/property-accessors/S11.2.1_A4_T2): Function for a constructor, Object for Math, JSON, Reflect.
console.log(typeof Object.constructor, Object.constructor === Function, Object["constructor"] === Function);
console.log(Array.constructor === Function, Promise.constructor === Function, Math.constructor === Object, JSON.constructor === Object, Reflect.constructor === Object);
