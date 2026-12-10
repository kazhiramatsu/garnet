// import() of a value: the specifiers its type allows and the relative ones its module spells are bundled, and the
// value's string picks the module at run time (Session 371); import.source; a default-exported function rebound.
import val from "./dv_rebound";
const a = "./dv_a";
const k: string = process.argv.length > 99 ? "x" : "b";
const table: Record<string, string> = { b: "./dv_b", c: "./dv_c" };
const m1 = await import(a);
console.log(m1.name, m1.default);
const m2 = await import(table[k]);
console.log(m2.name, m2 === await import(table[k]));
const which = Math.random() < 2 ? "./dv_a" : "./dv_c";
console.log((await import(which)).name, (await import(which)) === m1);
try { await import(table["zz"] ?? "./missing_" + k); } catch (e: any) { console.log("rejected", e instanceof Error); }
const spec = { toString() { return "./dv_c"; } };
console.log((await import(spec as any)).name);
try { await import({ toString() { throw "custom"; } } as any); } catch (e) { console.log("caught", e); }
// the source phase: a JavaScript module has no source object; a specifier whose ToString throws rejects with it
try { await import.source("./dv_a"); } catch (e: any) { console.log("source", e.name); }
try { await import.source({ toString() { throw "custom"; } } as any); } catch (e) { console.log("source", e); }
try { await import.source("./missing_" + k); } catch (e: any) { console.log("source", e.name); }
console.log(val(), val);
