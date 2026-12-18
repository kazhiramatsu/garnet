// A const enum's member read through `?.` (`E?.A`, `N?.F.B`, an optional chain that goes on after it), and a member
// whose value is -0: TypeScript writes the constant in the member's place, a -0 as 0, and garnet erases the enum
// object. The optional chain read undefined off the missing object and the -0 member threw (Session 373's erasure,
// fixed in Session 374); before the erasure the -0 member read as -0.
const enum E { M = -1, A = 7, S = "s" }
namespace N { export const enum F { B = 3 } }
const enum Neg { M = -1, Z = -0, H = 0.5 }
try { const t1 = E?.A; console.log(t1); } catch (e) { console.log("t1", (e as Error).constructor.name); }
try { console.log(E?.["S"]); } catch (e) { console.log("t2", (e as Error).constructor.name); }
try { console.log(N?.F.B); } catch (e) { console.log("t3", (e as Error).constructor.name); }
try { console.log(E?.S.length, E.S?.length); } catch (e) { console.log("t4", (e as Error).constructor.name); }
console.log(E[`A`], E["S"], N.F.B, E.M);
try { console.log(Object.is(Neg.Z, -0), Neg.Z, 1 / Neg.Z, Neg.H, Neg.M); } catch (e) { console.log("neg", (e as Error).constructor.name); }
