// @ts-nocheck
import { aVal } from "./a";
import { seenFlag } from "./b";
console.log("flag:", seenFlag, "aVal:", aVal, "log:", (globalThis as any).__tla_log.join(","));
