// As weak_type_while_bases_resolve.ts, with a required property that comes from the base: a weakness kept from
// before the base's members were there reports TS2559 (nothing in common) where TS2741 (`req` is missing) is due.
interface Base<U> { req: U }
interface C<T> extends Base<T extends C<T> ? 1 : 2> { opt?: T }
declare const s: { other: number };
const c: C<number> = s;
