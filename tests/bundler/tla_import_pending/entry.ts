// import() of a module that is still evaluating waits for it: one the program runs statically, a lazy module's static
// dependency, the entry itself.
import { slow } from "./slow";
import "./asker";
import("./entry").then((ns) => console.log("entry's own", ns.last));
export const last = slow * 2;
console.log("entry", last);
