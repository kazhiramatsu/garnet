// undefined given to a number by an any, an unknown and a type parameter.
function show(n: number): string { return `${n} ${typeof n} ${n === undefined}`; }
const src: any[] = [undefined, 1];
function viaAny(v: any): string { return show(v); }
function viaT<T>(v: T): T { return v; }
function viaU(v: unknown): string { return show(v as number); }
class E {
  n: number;
  constructor(n: number) { this.n = n; }
}
function mk(v: any): E { return new E(v); }
function num(v: any): number { return v; }
function locals(v: any): string { let n: number = v; const k: number = n; return show(k); }
for (const v of src) {
  console.log(viaAny(v), "|", show(viaT<number>(v)), "|", viaU(v), "|", mk(v), mk(v).n, "|", show(num(v)), "|", locals(v));
}
class G<T> {
  v: T;
  constructor(v: T) { this.v = v; }
  get(): T { return this.v; }
}
const g = new G<number>(src[0]);
console.log(g.v, g.get(), show(g.v), show(g.get()), g);
const gs = src.map((v) => new G<number>(v));
for (const x of gs)
  console.log(show(x.v), show(x.get()));
