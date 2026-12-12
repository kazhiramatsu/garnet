// A struct access whose receiver is undefined or null (docs/receiver_proofs_design.md). Where the receiver's type
// names the root of a stable hierarchy, the failing side of the access's object test is a function that does not
// return, and the C compiler drops the tests of the same receiver after it: the first access must still throw what
// V8 throws, for a read and for a store, and an access after a caught throw must test again.
class P {
  x = 1;
  y = 2;
  next: P | undefined = undefined;
}
class Q extends P {
  z = 3;
}
function sum3(arr: P[], i: number): number {
  const p = arr[i];
  return p.x + p.y + (p.next !== undefined ? p.next.x : 0);
}
function setXY(arr: P[], i: number, v: number): void {
  const p = arr[i];
  p.x = v;
  p.y = v + 1;
}
// the same receiver read again after its first read threw and was caught
function twice(arr: P[], i: number): string {
  const p = arr[i];
  let out = "";
  try {
    out += p.x;
  } catch (e) {
    out += (e as Error).message;
  }
  try {
    out += "," + p.y;
  } catch (e) {
    out += "," + (e as Error).message;
  }
  return out;
}
// a store first, then reads
function bump(arr: P[], i: number): number {
  const p = arr[i];
  p.x += 10;
  return p.x + p.y;
}
// a subclass's field (a class test, whose failing side returns) beside the root's (an object test)
function zOf(arr: Q[], i: number): number {
  const q = arr[i];
  return q.x * 100 + q.z;
}
// null, by a field that holds it
class Holder {
  p: P | null = null;
}
function held(h: Holder): number {
  const p = h.p!;
  return p.x + p.y;
}
function attempt(name: string, f: () => unknown): void {
  try {
    console.log(name, f());
  } catch (e) {
    console.log(name, (e as Error).constructor.name, (e as Error).message);
  }
}
const a: P[] = [new P(), new Q()];
a[0].next = a[1];
const qs: Q[] = [new Q()];
attempt("sum3 0", () => sum3(a, 0));
attempt("sum3 1", () => sum3(a, 1));
attempt("sum3 5", () => sum3(a, 5));
attempt("setXY 7", () => setXY(a, 7, 3));
attempt("setXY 1", () => setXY(a, 1, 10));
attempt("sum3 1", () => sum3(a, 1));
attempt("twice 0", () => twice(a, 0));
attempt("twice 9", () => twice(a, 9));
attempt("bump 0", () => bump(a, 0));
attempt("bump 4", () => bump(a, 4));
attempt("zOf 0", () => zOf(qs, 0));
attempt("zOf 3", () => zOf(qs, 3));
const h = new Holder();
attempt("held null", () => held(h));
h.p = a[0];
attempt("held", () => held(h));
