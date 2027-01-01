// Date.parse of texts put together at random out of the pieces that V8's parser knows.
let seed = 12345; const r = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const pieces = ["1", "2", "12", "13", "31", "32", "0", "00", "01", "24", "59", "60", "99", "49", "50", "2020", "1999", "02020", "002020", "123456", "0900", "930", "12345", "999", "1000", ":", ":", ":", "::", "-", "-", "+", "/", ".", ",", " ", " ", " ", " ", "T", "t", "Z", "z", "GMT", "UTC", "UT", "EST", "pdt", "PM", "am", "Jan", "february", "Dec", "Mon", "Thu,", "foo", "(", ")", "(x)", "((y) z)", "\u202f", "\u00e9", "\t", "é2", "'", "\u0000"];
const isos = ["2020-01-02", "2020-01-02T03:04", "2020-01-02T03:04:05.678", "+002020-01-02", "2020-1-2", "1/2/2020", "Jan 2 2020", "2 Jan 2020", "03:04", "3:04:05", "GMT+0900", "-05:00"];
let shown = 0;
for (let i = 0; i < 2500; i++) {
  let s = r(3) === 0 ? isos[r(isos.length)] : "";
  for (let k = 1 + r(7); k > 0; k--) s += r(12) === 0 ? isos[r(isos.length)] : pieces[r(pieces.length)];
  const t = Date.parse(s);
  if (t === t) shown++;
  console.log(JSON.stringify(s), t);
}
console.log(shown);
export {};
