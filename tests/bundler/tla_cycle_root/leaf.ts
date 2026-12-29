import { note } from "./log";
import { cycleValue } from "./cycle";
note("leaf begins");
await 0;
export const leafValue = 1;
export function both(): number { return leafValue + cycleValue; }
note("leaf ends");
