// A string whose text is ASCII but whose storage is two bytes a unit (what `replace`, `replaceAll`, `join` and a
// regexp replace leave after two-byte input) used as a property key: the key was interned from the storage's first
// `len` bytes ("n\0a\0" for "name"), so `o[k]` read, wrote and tested another property than the same text in one-byte
// storage, silently (on main before Session 374 as well; Map, Set and === were right). Session 374's review.
// which ordinary string operations produce two-byte strings with ASCII content, used as property keys
const src = "name\u2192value";
const cases: [string, string][] = [
  ["replace", "na\u2192me".replace("\u2192", "")],
  ["replaceAll", ("na\u2192me" as any).replaceAll("\u2192", "")],
  ["split", src.split("\u2192")[0]],
  ["trim", "\u3000name\u3000".trim()],
  ["lower", "NA\u2192ME".toLowerCase().replace("\u2192", "")],
  ["upper", "name\u03c9".toUpperCase().slice(0, 4).toLowerCase()],
  ["slice-long", ("\u2192" + "abcdefghijklmnopqrstuvwxyz").slice(1)],
  ["concat", ("\u2192" + "name").substring(1) + ""],
  ["join", ["na", "me"].join("\u2192").replace("\u2192", "")],
  ["json", JSON.parse('{"k":"name","x":"\u2192"}').k],
  ["regexp", "na\u2192me".replace(/\u2192/g, "")],
  ["padEnd", "name".padEnd(5, "\u2192").slice(0, 4)],
];
const expect: Record<string, string> = { "slice-long": "abcdefghijklmnopqrstuvwxyz" };
for (const [tag, k] of cases) {
  const want = expect[tag] ?? "name";
  const o: Record<string, number> = {};
  o[want] = 1;
  const m = new Map<string, number>([[want, 1]]);
  console.log(tag, k === want, o[k], k in o, m.get(k), JSON.stringify(Object.keys({ [k]: 2 })));
}
