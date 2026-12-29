import { note } from "./log";
import { leafValue } from "./leaf";
note("cycle begins " + leafValue);
await 0;
export const cycleValue = leafValue + 1;
note("cycle ends");
