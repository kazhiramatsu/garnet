// what `JSON.parse` gives is typed as an array and is none: its length is no number of elements (a TypeError in garnet)
function len(a: number[]): number { return a.length; }
function sum(a: number[]): number { let n = 0; for (let i = 0; i < a.length; i++) n += a[i]; return n; }
const w: any = JSON.parse('{"n":3,"o":{"length":"7"},"q":{"length":2,"0":5,"1":6},"a":[1,2]}');
for (const k of ["a", "n", "o", "q"]) try { console.log(len(w[k]), sum(w[k])); } catch (e) { console.log(String(e)); }
export {};
