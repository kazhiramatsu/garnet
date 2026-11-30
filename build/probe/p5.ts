function named1(a: number, b: number) { return a + b; }
const b1 = named1.bind(null);
const b2 = named1.bind(null, 1);
const b3 = b2.bind(null, 2);
const anon = (() => function () {})();
console.log(JSON.stringify([b1.name, b1.length, b2.name, b2.length, b3.name, b3.length, anon.bind(null).name, (() => 1).bind(null).name]));
console.log(b1, b3);
