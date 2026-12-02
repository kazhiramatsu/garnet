// Exercise predicted and learned slots, boxed sibling shapes and slow writes.
interface RecordFlags { flags: number }
function put(r: RecordFlags, i: number) {
  r.flags = i | 0;
  return r.flags & 255;
}
function boxed(r: any, value: any) { r.flags = value; }
function make(i: number): RecordFlags { return { flags: i | 0 }; }
function main() {
  const a = make(1);
  const b = { pad: 1, flags: 2 };
  console.log(put(a, 127), put(b, -1), put(a, 0x80000000));
  boxed(a, -0);
  console.log(Object.is(a.flags, -0), put(a, -47), a.flags);
  boxed(b, 2147483648);
  console.log(b.flags, put(b, 0x7fffffff));
  boxed(a, () => 17);
  console.log((a as any).flags(), put(a, 32));
  Object.freeze(b);
  try { put(b, 5); } catch (e) { console.log(e instanceof TypeError); }
  let last = 0;
  const accessor = { get flags() { return last; }, set flags(n: number) { last = n + 1; } };
  console.log(put(accessor, 40), last);
}
main();
