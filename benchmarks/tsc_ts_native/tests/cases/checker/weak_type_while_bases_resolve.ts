// A type's weakness (every property optional, no signature) asked while its bases are being resolved: the
// conditional type argument of `Marker` relates something to `C<T>` at a moment when `C<number>` has its own
// members and not yet `Opt`'s. An answer kept from that moment loses the TS2559 below (the earlier base's
// patch 0016 kept it: `benchmarks/tsc_ts_native/patches/README.md`, "Retired").
interface Opt { a?: number }
interface Marker<U> {}
interface C<T> extends Opt, Marker<T extends C<T> ? 1 : 2> {}
declare const s: { other: number };
const c: C<number> = s;
