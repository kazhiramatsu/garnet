// Repeated conditional instantiation interleaved with a different mapping.
// A successful lookup may recycle its scratch list. A cached miss keeps it.
type UnwrapValue<T> = T extends { value: infer V } ? V : T;
type Both<A, B> = [UnwrapValue<A>, UnwrapValue<B>];
type XY = Both<{ value: 1 }, { value: "two" }>;
type YX = Both<{ value: "two" }, { value: 1 }>;
type Again = Both<{ value: 1 }, { value: "two" }>;
declare const xy: XY, yx: YX;
const same: Again = xy;
const reversed: Again = yx;
const first: 1 = xy[0];
const second: "two" = xy[1];

// A property can be supplied by a declaration, an index signature or both.
type Indexed = { item: string } | { [name: string]: number } | { [name: string]: boolean };
declare const indexed: Indexed;
const wide: string | number | boolean = indexed.item;
const narrow: string = indexed.item;
interface Fluent<A, B> { self: this; pair: Both<A, B> }
interface Chain<C> extends Fluent<{ value: C }, string> { next: this }
declare const chain: Chain<number>;
const ok: [number, string] = chain.self.next.pair;
const bad: [string, number] = chain.self.next.pair;
