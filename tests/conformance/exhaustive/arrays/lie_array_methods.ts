// a value typed as an array that is none: a method is the value's own by the name, or the TypeError that it has none
const w: any = JSON.parse('{"n":3,"s":"abc","z":null,"o":{"length":2,"0":5,"1":6},"e":{},"t":true}');
w.m = { push: (x: number) => 77, map: (f: unknown) => "own map", get: (k: string) => "own get", set: (k: string, v: number) => 9, has: () => 1, size: "big", forEach: () => 5, slice: () => "sl", indexOf: () => 4, join: () => "j", getTime: () => 8, length: 3 };
function t(k: string, f: () => unknown): void { try { console.log(k, f()); } catch (e) { console.log(k, e instanceof TypeError); } }
for (const k of ["n", "s", "z", "o", "e", "t", "m", "u"]) {
  const a: number[] = w[k];
  t(k + " push", () => a.push(1)); t(k + " pop", () => a.pop()); t(k + " map", () => a.map((x) => x + 1)); t(k + " slice", () => a.slice(1)); t(k + " indexOf", () => a.indexOf(5)); t(k + " join", () => a.join("-")); t(k + " forEach", () => a.forEach((x) => {}));
  t(k + " filter", () => a.filter((x) => x > 1)); t(k + " reduce", () => a.reduce((x, y) => x + y, 0)); t(k + " inc", () => a.includes(5)); t(k + " concat", () => a.concat([1])); t(k + " sort", () => a.sort((x, y) => x - y)); t(k + " rev", () => a.reverse()); t(k + " some", () => a.some((x) => x > 0)); t(k + " find", () => a.find((x) => x > 0)); t(k + " fill", () => a.fill(0)); t(k + " spl", () => a.splice(0, 1)); t(k + " shift", () => a.shift()); t(k + " unsh", () => a.unshift(3)); t(k + " every", () => a.every((x) => x > 0)); t(k + " fi", () => a.findIndex((x) => x > 0)); t(k + " keys", () => [...a.keys()].length); t(k + " last", () => a.lastIndexOf(5)); t(k + " flat", () => a.flatMap((x) => [x]));
  t(k + " spread", () => [...a]); t(k + " [0]", () => a[0]); t(k + " isArr", () => Array.isArray(a)); t(k + " set", () => { if (k !== "z" && k !== "u" && k !== "o") return 0; a[0] = 1; return a[0]; }); t(k + " from", () => Array.from(a)); t(k + " max", () => Math.max(...a)); t(k + " json", () => JSON.stringify(a));
}
export {};
