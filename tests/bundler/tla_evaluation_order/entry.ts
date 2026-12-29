// When a module finishes, everything it was the last dependency of runs in the same job, in the order the graph's walk
// reached it (AsyncModuleExecutionFulfilled): `after` runs before `waits` has ended, no tick of `clock` falls between
// `chain1`, `chain2` and the entry's other dependencies.
import "./clock";
import "./plain";
import "./waits";
import "./after";
import "./chain2";
console.log("entry");
