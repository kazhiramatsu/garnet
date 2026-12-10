// @ts-nocheck
// EXPECT-REJECT: an import of a name the module does not export is a SyntaxError when the graph is linked (Session 371)
import { nothere } from "./rl_dep";
console.log(nothere);
