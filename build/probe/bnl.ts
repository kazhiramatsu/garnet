// A bound function's name is "bound " and its target's, its length the target's less the
// arguments bound (not below 0); a bound function of a bound function, of an anonymous function,
// of a class, of a function whose length or name the program redefined.
function named1(a: number, b: number) { return a + b; }
const b1 = named1.bind(null);
const b2 = named1.bind(null, 1);
const b3 = b2.bind(null, 2);
const b4 = named1.bind(null, 1, 2, 3);
const anon = (() => function () {})();
class K { constructor(public x: number) {} }
const BK = K.bind(null);
console.log(JSON.stringify([b1.name, b1.length, b2.name, b2.length, b3.name, b3.length, b4.length]));
console.log(JSON.stringify([anon.bind(null).name, (() => 1).bind(null).name, BK.name, BK.length, b3(), b4()]));
const redefined = function f(a: number) { return a; };
Object.defineProperty(redefined, "length", { value: 5 });
Object.defineProperty(redefined, "name", { value: "renamed" });
const br = redefined.bind(null, 1);
console.log(JSON.stringify([br.name, br.length]));
console.log(b1, b3, [br]);
