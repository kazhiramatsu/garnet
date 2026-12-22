// Typed arrays that reach a class's fields by way of parameters, returns and a list of spare ones, and what must not be
// taken for one: a field that also receives an array of numbers or another element type, one read before its first
// store, a spare list that hands out undefined.
class Spare { array: Int32Array | undefined = undefined; next: Spare | undefined = undefined; }
class Spares { heads: (Spare | undefined)[] = []; unused: Spare | undefined = undefined; }
const spares = new Spares();
for (let i = 0; i < 32; i++) spares.heads.push(undefined);
function take(length: number): Int32Array {
  const size = 31 - Math.clz32(length), cell = spares.heads[size];
  if (cell === undefined) return new Int32Array(length);
  const array = cell.array!;
  spares.heads[size] = cell.next; cell.array = undefined; cell.next = spares.unused; spares.unused = cell;
  return array;
}
function give(array: Int32Array): void {
  array.fill(0);
  const size = 31 - Math.clz32(array.length), cell = spares.unused ?? new Spare();
  spares.unused = cell.next; cell.array = array; cell.next = spares.heads[size]; spares.heads[size] = cell;
}
class Table {
  slots: Int32Array; tags: Int32Array | undefined = undefined; count = 0;
  constructor(room: number) { this.slots = take(room); }
  add(key: number): boolean {
    if (this.count * 2 >= this.slots.length) this.grow();
    let i = Math.imul(key, 0x9e3779b1) >>> 0 & this.slots.length - 1;
    while (this.slots[i] !== 0) { if (this.slots[i] === key) return false; i = (i + 1) & this.slots.length - 1; }
    this.slots[i] = key; this.count++; return true;
  }
  grow(): void {
    const old = this.slots; this.slots = take(old.length * 2); this.count = 0;
    for (let i = 0; i < old.length; i++) if (old[i] !== 0) this.add(old[i]);
    give(old);
  }
  sum(): number { let s = 0; for (let i = 0; i < this.slots.length; i++) s += this.slots[i]; return s; }
}
const out: string[] = [];
for (let round = 0; round < 3; round++) {
  const t = new Table(4); let added = 0;
  for (let k = 1; k <= 100; k++) if (t.add((k * 7) % 61 + 1)) added++;
  out.push([added, t.count, t.slots.length, t.sum()].join());
}
let spareCount = 0, spareWords = 0;
for (const head of spares.heads) for (let c = head; c !== undefined; c = c.next) { spareCount++; spareWords += c.array!.length; }
out.push(spareCount + "," + spareWords);

// one holder, two element types, both through a parameter: no field of it is "always an Int32Array"
class Either { words: Int32Array | Uint8Array; constructor(w: Int32Array | Uint8Array) { this.words = w; } at(i: number): number | undefined { return this.words[i]; } }
function either(w: Int32Array | Uint8Array): Either { return new Either(w); }
const a = either(new Int32Array([-1, 300, 7])), b = either(new Uint8Array([255, 44, 9]));
out.push([a.at(0), a.at(1), b.at(0), b.at(1), a.at(3), b.at(5)].join());

// a plain array behind the type, through the same setter
class Holder { data: Int32Array | undefined = undefined; set(d: Int32Array): void { this.data = d; } get(i: number): number | undefined { return this.data === undefined ? undefined : this.data[i]; } }
const h = new Holder();
out.push(String(h.get(0)));
h.set(new Int32Array([5, 6])); out.push(h.get(1) + "," + h.get(2));
h.set([1.5, 2.5, 3.5] as unknown as Int32Array); out.push(h.get(0) + "," + h.data!.length);
h.set(new Int32Array(2)); out.push(h.get(0) + "," + h.data!.length);

// read before the first store
class Late { view!: Float64Array; size(): number { return this.view === undefined ? -1 : this.view.length; } keep(v: Float64Array): this { this.view = v; return this; } }
function pass(v: Float64Array): Float64Array { return v; }
const late = new Late(); out.push(String(late.size())); out.push(String(late.keep(pass(new Float64Array(3).fill(0.5))).size() + late.view[2]));
try { out.push(String(new Late().view[0])); } catch (e) { out.push((e as Error).constructor.name); }
console.log(out.join("\n"));
