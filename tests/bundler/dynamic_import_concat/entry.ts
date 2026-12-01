// import() of a specifier the program concatenates (Session 371, test262 dynamic-import/assignment-expression/*): the
// strings its pieces can make name bundled modules; a module that cannot load rejects its import() and does not run.
// (The targets are .mts files, which "./x.mjs" names under TypeScript's resolution and under Node's.)
let dir = "./dic_target";
const a = "_a.mjs";
const b = "_b.mjs";
console.log((await import(dir + a)).name);
console.log((await import(`${dir}${b}`)).name);
console.log((await import(dir += a)).name, dir);
try { await import("./dic_unloadable"); console.log("loaded"); } catch (e: any) { console.log("rejected", (globalThis as any).unloadableRan === undefined); }
