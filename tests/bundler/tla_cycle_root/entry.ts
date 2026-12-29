// A module outside an import cycle waits for the cycle's root, whichever member it imports: `observer` asks for `leaf`,
// which has finished while `cycle` still awaits; `plainObserver` for `plainLeaf`, which never awaits. Inside the cycle a
// member waits for the member itself (`cycle` for `leaf`).
import { log } from "./log";
import "./cycle";
import "./observer";
import "./plainCycle";
import "./plainObserver";
console.log("entry", log.join(" "));
