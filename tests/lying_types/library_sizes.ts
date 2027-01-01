// a value typed as one of the library's objects that is none: a number that such an object has (`size`, `byteLength`) is a TypeError in
// garnet, where V8 reads a property that is not there
const w: any = JSON.parse('{"m":{"a":1},"s":["a"],"b":[1,2]}');
const m: Map<string, number> = w.m, s: Set<string> = w.s, b: ArrayBuffer = w.b;
console.log("begins"); for (const f of [() => m.size, () => s.size, () => b.byteLength, () => b.byteLength + 1]) try { console.log(f()); } catch (e) { console.log(String(e)); }
export {};
