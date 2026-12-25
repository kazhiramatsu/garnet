// @oracle esnext
// T21: instances that do not escape (stack, scalar replacement), read before their array field's store.
class P {
  f!: number[];
  g: number[] = [1];
  both(): number { return this.f.length + this.g.length; }
}
function once(): number {
  const p = new P();
  let n = 0;
  try { n += p.f.length; } catch (e) { n += 100; }
  p.f = [1, 2];
  return n + p.f.length + p.g.length + p.both();
}
function looped(): number {
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const p = new P();
    if (i >= 1) { try { n += p.f.length; } catch (e) { n += 100; } }
    p.f = [1, 2];
    n += p.g.length;
  }
  return n;
}
function branch(c: boolean): number {
  const p = new P();
  if (c) p.f = [1, 2, 3];
  let n = 0;
  try { n += p.f.length; } catch (e) { n += 1000; }
  try { n += p.both(); } catch (e) { n += 5000; }
  return n;
}
console.log(once(), looped(), branch(true), branch(false));
