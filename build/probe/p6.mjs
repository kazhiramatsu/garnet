class WithToString {
    toString() { return "custom"; }
}
class Sub extends WithToString {
}
class E2 extends Error {
}
const o = { toString() { return "own"; } };
console.log(WithToString.prototype.hasOwnProperty("toString"), Sub.prototype.hasOwnProperty("toString"), E2.prototype.hasOwnProperty("toString"), o.hasOwnProperty("toString"));
console.log(Object.prototype.hasOwnProperty("toString"), Error.prototype.hasOwnProperty("toString"));
console.log(Object.getPrototypeOf(new Sub()) === Sub.prototype, Object.getPrototypeOf(Sub.prototype) === WithToString.prototype);
