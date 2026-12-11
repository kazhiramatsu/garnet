// The order of a type's properties is the order of their declarations, and a base that inherits through a
// mapped type takes its properties' declarations from a type argument: `D<X1>` and `D<X2>` list `a` and `b`
// at different places relative to `own` (X1 is declared before `B`, X2 after `D`). An order kept from the
// first instantiation and replayed for the next names `a` as the first mismatch below where `own` is, and
// lists the missing properties of `D<X2>` in the order of `D<X1>` (the earlier base's patch 0020).
interface X1 { a: string; b: number }
interface B<T extends { a: unknown; b: unknown }> extends Pick<T, 'a' | 'b'> { own: boolean }
interface D<T extends { a: unknown; b: unknown }> extends B<T> { d: string }
interface X2 { a: string; b: number }
declare const s1: { d: string; own: boolean; a: string; b: number };
const ok: D<X1> = s1;
declare const s2: { d: string; own: number; a: number; b: number };
const bad: D<X2> = s2;
declare const s3: {};
const bad2: D<X2> = s3;
