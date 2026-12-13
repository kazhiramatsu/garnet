// A single property lookup, materialization, and inherited properties must
// all describe the same instantiation. Cross the boundary of a packed word.
interface Row<T> {
  a: T; b: T; c: T; d: T; e: T; f: T; g: T; h: T;
  i: T; j: T; k: T; l: T; m: T; n: T; o: T; p: T;
  q: T; last: this;
}
interface Derived<T> extends Row<T> { own: T }
type Pair<X, Y> = { x: X, y: Y };
type Nested<T> = { [K in keyof T]: Pair<T[K], Pair<K, T[K]>> };
declare function infer<T>(value: T, project: (arg: T) => Nested<T>): Nested<T>;
declare const one: Derived<string>, two: Derived<number>;
declare const mapped: Nested<Derived<string>>;
const first: string = one.q;
const second: number = two.last.q;
const projected = infer(one, () => mapped);
const ok: string = projected.q.y.y;
const all: Row<number> = two;
const badWord: string = two.q;
const badOrder: Pair<string, number> = {} as Pair<number, string>;
const badNested: number = projected.p.y.y;
const badAfterLookup: Row<number> = one;
