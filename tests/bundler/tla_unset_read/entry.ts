// A module that waits for nothing runs while another awaits: through an import cycle it reads what that one has not
// declared yet, a ReferenceError.
import { late } from "./late";
import "./reader";
export function read(): number { return late; }
console.log("entry", read());
