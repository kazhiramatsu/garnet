import * as mid from "./essn_mid";
import { "a b" as ab, Plain } from "./essn_mid";
const ns: any = mid;
console.log(Object.keys(mid).join(), ns.All.m, ns["a b"].f(), ab.m, ab === Plain, ns.All === Plain);
