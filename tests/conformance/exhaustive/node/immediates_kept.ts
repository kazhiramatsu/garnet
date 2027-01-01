// the callbacks that wait for their turn are kept while the ones before them run
const got: number[] = [];
for (let i = 0; i < 40; i++) { const o = { i, text: "n" + i }; setImmediate((x: { v: number[] }) => { const junk: object[] = []; for (let k = 0; k < 20000; k++) junk.push({ k, t: "s" + k }); got.push(o.i + o.text.length + x.v.length + (junk.length > 0 ? 0 : 1)); if (i === 39) setImmediate(() => console.log(got.length, got.join())); }, { v: [i, i] }); }
export {};
