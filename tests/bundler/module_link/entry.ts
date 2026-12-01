// @ts-nocheck
// Module linking (Session 371, docs/module_linking_design.md): an import of a name a star export reaches through a
// cycle; a namespace that leaves out a name two star exports provide differently; a namespace import's binding before
// its statement; lazy modules that cannot be linked reject their import() with a SyntaxError, and none of them runs.
console.log(typeof hoisted, Object.keys(hoisted));
import { foo } from "./ml_a";
import * as amb from "./ml_amb";
import * as hoisted from "./ml_c";
console.log(foo, Object.keys(amb), "x" in amb, amb.y);
for (const spec of ["./ml_missing", "./ml_ambiguous_import", "./ml_cycle", "./ml_early", "./ml_imports_bad", "./ml_fine"]) {
  try { const ns = await import(spec); console.log(spec.replace(".mjs", ""), "loaded", Object.keys(ns)); } catch (e) { console.log(spec.replace(".mjs", ""), e.name); }
}
try { await import("./ml_missing"); } catch (e) { console.log("again", e.name); }
