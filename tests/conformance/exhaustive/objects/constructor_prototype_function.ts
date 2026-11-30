// @ts-nocheck
// A function is an object: as a constructor's `prototype` (`F.prototype = G`) it is what `new F()` inherits from, for an
// ES5 constructor and through Reflect.construct's new.target (it fell back to Object.prototype; test262 S13.2.2_A1_T1).
function PROTO() {}
PROTO.type = "monster";
function FACTORY() {}
FACTORY.prototype = PROTO;
const m = new FACTORY();
console.log(PROTO.isPrototypeOf(m), m.type, Object.getPrototypeOf(m) === PROTO, typeof m, m instanceof FACTORY);
class K {}
function NT2() {}
NT2.prototype = function protoFn() {};
const r2 = Reflect.construct(K, [], NT2);
console.log(Object.getPrototypeOf(r2) === NT2.prototype);
