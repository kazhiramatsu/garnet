import { note } from "./log";
import { plainValue } from "./plainCycle";
export const plainName = "plain";
export function read(): number { return plainValue; }
note("plain leaf");
