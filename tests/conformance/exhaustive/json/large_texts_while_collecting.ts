// Large texts: arrays and objects that are old when young values come into them.
const big = (n: number): string => { const p: string[] = []; for (let i = 0; i < n; i++) p.push(i % 3 === 0 ? '{"id":' + i + ',"s":"text number ' + i + '","t":["a long enough string ' + i + '",' + i + ']}' : i % 3 === 1 ? '"another string ' + i + '"' : '["' + i + ' and more text",[' + i + ']]'); return "[" + p.join() + "]"; };
const keys = (n: number): string => { const p: string[] = []; for (let i = 0; i < n; i++) p.push('"key' + i + '":{"v":"value text ' + i + '","w":[' + i + ']}'); return "{" + p.join() + "}"; };
const check = (v: any, n: number): number => { let bad = 0; for (let i = 0; i < n; i++) { const e = v[i]; if (i % 3 === 0 ? e.id !== i || e.s !== "text number " + i || e.t[0] !== "a long enough string " + i || e.t[1] !== i : i % 3 === 1 ? e !== "another string " + i : e[0] !== i + " and more text" || e[1][0] !== i) bad++; } return bad; };
for (let r = 0; r < 3; r++) {
  const v = JSON.parse(big(60000)); console.log(v.length, check(v, 60000));
  const k = JSON.parse(keys(20000)); let bad = 0; for (let i = 0; i < 20000; i++) if (k["key" + i].v !== "value text " + i || k["key" + i].w[0] !== i) bad++; console.log(Object.keys(k).length, bad);
  let calls = 0; const w = JSON.parse(big(20000), (key, x) => { calls++; return x; }); console.log(calls, check(w, 20000));
}
export {};
