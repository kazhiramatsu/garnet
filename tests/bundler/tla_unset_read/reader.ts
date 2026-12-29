import { read } from "./entry";
try { console.log("reader", read()); } catch (e) { console.log("reader", (e as Error).name); }
