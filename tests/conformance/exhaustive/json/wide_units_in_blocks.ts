// A JSON text of two bytes a character whose strings have one character above U+00FF, at every place of a block of sixteen bytes
// and with each bit of its upper byte: a reader that looks at the top bits alone takes such a string for one of single bytes.
const plain = "ab cd ef gh ij kl mn op";
let wrong = 0, seen = 0;
for (let bit = 0; bit < 16; bit++) for (const low of [0x28, 0x41, 0x80, 0xff]) for (let at = 0; at < plain.length; at++) {
  const unit = (1 << bit) | low;
  if (unit >= 0xd800 && unit <= 0xdfff) continue;
  const s = plain.slice(0, at) + String.fromCharCode(unit) + plain.slice(at);
  for (const text of [JSON.stringify(s), `{"k":"日","v": ${JSON.stringify(s)}}`, `["日",${JSON.stringify(s)}]`]) {
    const read: any = JSON.parse(text);
    const got: string = typeof read === "string" ? read : Array.isArray(read) ? read[1] : read.v;
    seen++;
    if (got !== s || got.charCodeAt(at) !== unit || JSON.stringify(got) !== JSON.stringify(s)) wrong++;
  }
  const key = JSON.parse(`{"日":1,${JSON.stringify(s)}:2}`);
  if (key[s] !== 2 || Object.keys(key)[1] !== s) wrong++;
}
console.log(seen, wrong);
export {};
