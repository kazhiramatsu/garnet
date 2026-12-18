// A type of optional properties only (an options bag) refuses a primitive directly, TypeScript's weak-type check, and
// takes one through `{}` without a cast. The strict profile read `if (o)` and `!o` on such a local as "not nullish",
// so "" and 0 behind it were truthy (on main before Session 374 as well). Session 374's review.
interface Opts { a?: number; b?: string }
function check(o: Opts | undefined): string { return o ? "truthy" : "falsy"; }
function neg(o: Opts): boolean { return !o; }
function both(o: Opts, p: Opts): string { return o && p ? "both" : "not both"; }
const z: {} = 0;
const e: {} = "";
const s: {} = "s";
const o1: Opts = z;
const o2: Opts = e;
const o3: Opts = s;
console.log(check(o1), check(o2), check(o3), check({}), check(undefined));
console.log(neg(o1), neg(o2), neg(o3), neg({ a: 1 }));
console.log(both(o3, {}), both(o2, {}));
