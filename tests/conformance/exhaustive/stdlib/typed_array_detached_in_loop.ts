// A loop over a typed array that calls something which detaches the view's buffer (`transfer`) or shrinks it
// (`resize` of a resizable buffer): every access after the call sees the view as it is then (length 0 after a
// transfer: reads are undefined, writes do nothing). The loop hoisted the view's length and data pointer and read and
// wrote the freed bytes, silently (a fault after a transfer before s373-perf; the nested loop and the shrink were
// wrong before it as well). A program that names transfer or resize keeps every access per use. Session 374's review.
let keep: ArrayBuffer[] = [];
function detach(b: ArrayBuffer): void { keep.push((b as any).transfer()); }
function readsAndWrites(): void {
  const buf = new ArrayBuffer(4096);
  const v = new Uint8Array(buf);
  for (let i = 0; i < 4096; i++) v[i] = (i & 7) + 1;
  let s = 0;
  for (let i = 0; i < 4096; i++) {
    if (i === 2) detach(buf);
    s += v[i];
  }
  console.log(s, v.length);
  let w = 0;
  const u = new Uint8Array(new ArrayBuffer(64));
  for (let i = 0; i < 64; i++) {
    if (i === 1) detach(u.buffer);
    u[i] = 9;
    w++;
  }
  console.log(w, u.length);
}
readsAndWrites();
function nested(): void {
  const buf = new ArrayBuffer(4096);
  const v = new Uint8Array(buf);
  for (let i = 0; i < 4096; i++) v[i] = (i & 7) + 1;
  let s = 0;
  for (let i = 0; i < 4; i++) {
    if (i === 1) detach(buf);
    for (let j = 0; j < 16; j++) {
      s += v[j];
    }
    s += v.length;
  }
  console.log(s, v.length);
}
nested();
function shrink(rab: ArrayBuffer): void { (rab as any).resize(4); }
function resizes(): void {
  const rab = new (ArrayBuffer as any)(8, { maxByteLength: 16 }) as ArrayBuffer;
  const v = new Uint8Array(rab);
  for (let i = 0; i < 8; i++) v[i] = i + 1;
  let s = 0;
  let cnt = 0;
  for (let i = 0; i < 8; i++) {
    if (i === 2) shrink(rab);
    const x = v[i];
    if (x === 0) cnt++;
    s += x;
  }
  console.log(s, cnt, v.length);
  // a write after the shrink
  for (let i = 0; i < 8; i++) {
    v[i] = 7;
  }
  (rab as any).resize(8);
  let t = 0;
  for (let i = 0; i < 8; i++) t += v[i];
  console.log(t, v.length);
}
resizes();
