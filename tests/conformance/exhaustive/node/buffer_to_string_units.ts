// Buffer.prototype.toString of the encodings a code unit at a time (utf16le, latin1, ascii): lone surrogates,
// odd starts and lengths, bytes past 127, long texts; the string equals the one made otherwise and is a key of
// the same property.
const out: string[] = [];
const show = (s: string): string => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16)).join(" ");
const units = new Uint16Array([0x68, 0x69, 0xd83d, 0xde00, 0xd800, 0x41, 0xdc00, 0xff, 0x100, 0]);
const b = Buffer.from(units.buffer);
out.push(show(b.toString("utf16le")), show(b.toString("utf16le", 0, 4)), show(b.toString("ucs2", 4, 8)));
// from an odd byte: units across the pairs; an odd last byte is left out
out.push(show(b.toString("utf16le", 1, 8)), show(b.toString("utf16le", 1, 2)), b.toString("utf16le", 3, 3).length + "");
out.push(show(b.subarray(1).toString("utf16le")), show(b.subarray(1, 6).toString("utf-16le", 1)));
const all = Buffer.from(Uint8Array.from({ length: 256 }, (_, i) => i));
out.push(show(all.toString("latin1", 120, 136)), show(all.toString("binary", 250)), show(all.toString("ascii", 120, 136)));
out.push(all.toString("latin1").length + "," + all.toString("ascii").length + "," + all.toString("latin1", 300).length);
// short, medium and long texts against the strings themselves
for (const text of ["", "a", "abcde", "abcdef", "caf\u00e9", "\u3042\u3044", "x".repeat(300), "\u00ff".repeat(5000), ("ab\u4e00" + "c").repeat(4000)]) {
  const e = Buffer.from(text, "utf16le").toString("utf16le");
  const record: Record<string, number> = { [text]: 1 };
  out.push([e === text, e.length === text.length, record[e] === 1, e < text + "a", new Set([text]).has(e)].join());
  const l = Buffer.from(text, "latin1").toString("latin1");
  out.push([l.length, l === text, show(l.slice(-3))].join());
}
// a range past the end, a reversed one, a fraction
out.push(b.toString("utf16le", 16, 1000).length + "," + b.toString("utf16le", 8, 4).length + "," + show(b.toString("latin1", 0.9, 2.9)));
console.log(out.join("\n"));
