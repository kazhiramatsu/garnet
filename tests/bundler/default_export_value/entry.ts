// `export default <name>` is a value, not an alias of the binding (Session 371, test262 module-code/
// eval-export-dflt-*): what an importer sees is the value at the statement.
import d, { counter, bump, named, relabel } from "./dev_dep";
import Shape, { replace } from "./dev_class";
console.log(d, counter);
bump(); relabel();
console.log(d, counter, named);
replace();
console.log(new Shape().name());
