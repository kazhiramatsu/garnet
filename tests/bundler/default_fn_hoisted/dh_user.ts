// runs before dh_fn (a cycle): its default is the hoisted function already
import f from "./dh_fn";
export const early = [f(), f.name];
