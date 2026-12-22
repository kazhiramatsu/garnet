// The host's zeroPages (scratch memory given back to the system) is `fill(0)` to the program: over a whole large
// buffer, a part of one that begins and ends inside a page, a small one, a view of every element size, and the
// neighbours of the part keep their contents. V8's run fills.
type View = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float64Array;
interface Host { zeroPages?: (view: View) => void }
const host = (globalThis as { __garnet_node?: Host }).__garnet_node;
const zero = (v: View): void => { if (host !== undefined && host.zeroPages !== undefined) host.zeroPages(v); else v.fill(0); };
const sum = (v: View): number => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]; return s; };
const out: string[] = [];
for (const bytes of [64, 40000, 1 << 20, (1 << 20) + 24, 5000000]) {
  const all = new Uint8Array(bytes).fill(3);
  const inner = all.subarray(5, bytes - 7);
  zero(inner);
  out.push([bytes, sum(all), sum(inner), all[4], all[5], all[bytes - 8], all[bytes - 7]].join());
  all.fill(2);
  zero(all.subarray(100, 100));
  out.push(sum(all) + "," + (sum(all) === bytes * 2));
  const wide = new Float64Array(all.buffer, 8, (bytes >> 3) - 2);
  zero(wide);
  out.push([sum(wide), sum(all), all[7], all[8]].join());
  zero(all);
  all[bytes - 1] = 9; all[0] = 1;
  out.push([sum(all), all[0], all[1], all[bytes - 1]].join());
}
const units = new Uint16Array(1 << 20);
for (let i = 0; i < units.length; i++) units[i] = i & 255;
zero(units);
units[units.length - 1] = 7;
out.push(sum(units) + "," + units.length);
console.log(out.join("\n"));
