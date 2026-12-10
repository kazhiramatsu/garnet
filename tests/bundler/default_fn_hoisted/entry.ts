// `export default function () {}` and its generator form are hoisted as a named declaration is: an importer in a
// cycle calls the default before the exporting module's code runs (Session 371, test262
// language/module-code/instn-named-bndng-dflt-fun-anon, -gen-anon).
import f from "./dh_fn";
import g from "./dh_gen";
console.log(f(), f.name, g().next().value, g.name);
