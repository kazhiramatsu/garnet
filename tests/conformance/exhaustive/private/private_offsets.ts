// @oracle esnext
// A private number field as the base of an index that is read and written through: the reads and the writes agree.
class V { #a: number; #b: number; #by: Uint8Array; constructor(x: any) { let len = 0; let total: number = x.total; len = total - 1; this.#a = len; this.#b = +x.n; this.#by = new Uint8Array(200); }
 #at(i: number, size: number): number { const have = this.#by.length, off = this.#a; if (off + i + size <= have && i + size <= this.#b) return off + i; return i + this.#a; }
 get(i: number): number { const k = this.#at(i, 1); return this.#by[k]; } 
 set(i: number, v: any): void { this.#by[this.#at(i, 1)] = v; } }
const v = new V({ total: 5, n: 100 }); let s = 0; for (let i = 0; i < 10; i++) { v.set(i, i); s += v.get(i); } console.log(s);
class W { #a: number; #b: number; #by: Uint8Array; constructor(x: any) { let len = 0; let total: number = x.total; len = total - 1; this.#a = len; this.#b = +x.n; this.#by = new Uint8Array(200); }
 #vl(x: any): number { const t: number = x.q; return t - this.#b; }
 #at(i: number, size: number): number { const have = this.#by.length, off = this.#a; if (off + i + size <= have && i + size <= this.#b) return off + i; if (i + size > this.#vl({ q: 1 })) throw new RangeError("x"); return i + this.#a; }
 get(i: number): number { const k = this.#at(i, 1); return this.#by[k]; } }
const w = new W({ total: 5, n: 100 }); let u = 0; for (let i = 0; i < 10; i++) u += w.get(i); console.log(u);
export {};
