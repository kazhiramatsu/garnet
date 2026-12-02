// Keep a promoted owner alive while replacing its last reference to each value.
class Holder {
  value: any;
  constructor() { this.value = null; }
}
const ring: Holder[] = [];
function churn(): void {
  for (let i = 0; i < 1024; i++) ring[i & 3] = new Holder();
}
function readAfterGC(h: Holder): void {
  churn();
  console.log(String(h.value));
}
function writeImmediate(h: Holder, i: number): void {
  let value: any;
  switch (i) {
    case 0: value = "abc"; break;
    case 1: value = "long static string"; break;
    case 2: value = true; break;
    case 3: value = undefined; break;
    case 4: value = null; break;
    default: value = 37; break;
  }
  h.value = value;
}
function writeType(h: Holder, x: unknown): void { h.value = typeof x; }
function writeDynamic(h: Holder, x: number): void { h.value = "" + x; }
function buildText(n: number): string {
  let text = "";
  for (let i = 0; i < n; i++) text += "ab";
  return text;
}
function writeBuilder(h: Holder, n: number): void { h.value = buildText(n); }
function writeBoxed(h: Holder, x: any): void { h.value = x; }
function writeMixed(h: Holder, x: any): void {
  let a: any = false;
  let b: any = true;
  for (let i = 0; i < 3; i++) {
    b = a;
    a = x;
  }
  h.value = b;
}
function writeCaught(h: Holder, x: unknown): void {
  try { throw x; } catch (e) { h.value = e; }
}
const owner = new Holder();
churn();
for (let i = 0; i < 6; i++) { writeImmediate(owner, i); readAfterGC(owner); }
writeType(owner, 1n); readAfterGC(owner);
writeDynamic(owner, 12345678); readAfterGC(owner);
writeBuilder(owner, 8); readAfterGC(owner);
writeBoxed(owner, 12345678901234567890n); readAfterGC(owner);
writeMixed(owner, ["young", "array"]); readAfterGC(owner);
writeCaught(owner, ["caught", "array"]); readAfterGC(owner);
