// A top-level await that nothing can settle ends the program with a warning and status 13, unless the program has set a
// status of its own. The program runs itself, once for each case.
import { spawnSync } from "node:child_process";

const forever = new Promise<void>(() => {});
const onExit = (then: () => void): void => {
  process.on("exit", (code) => { console.log("exit", code, process.exitCode); then(); });
};
const cases: { [name: string]: () => Promise<void> | void } = {
  plain: () => forever,
  listeners: () => {
    process.on("beforeExit", (code) => console.log("beforeExit", code, process.exitCode));
    onExit(() => {});
    return forever;
  },
  statusSet: () => { process.exitCode = 5; onExit(() => {}); return forever; },
  statusZero: () => { process.exitCode = 0; onExit(() => {}); return forever; },
  listenerSets: () => { onExit(() => { process.exitCode = 7; }); return forever; },
  listenerSetsZero: () => { onExit(() => { process.exitCode = 0; }); return forever; },
  exits: () => { setTimeout(() => process.exit(3), 1); return forever; },
  // 'beforeExit' settles it: the program goes on
  settledLate: () => new Promise<void>((resolve) => {
    let rounds = 0;
    process.on("beforeExit", () => { console.log("beforeExit"); if (rounds++ === 0) setTimeout(resolve, 1); });
  }),
  // a promise nobody awaits at the top level holds nothing up
  notAwaited: () => { void (async () => { await forever; })(); },
  fails: () => Promise.reject(new Error("fails")),
};

const name = process.argv[process.argv.length - 1];
if (name in cases) {
  await cases[name]();
  console.log("after the await");
} else {
  for (const c of Object.keys(cases)) {
    const r = spawnSync(process.execPath, [process.argv[1], c], { encoding: "utf8" });
    console.log(c, r.status, JSON.stringify(r.stdout), /unsettled top-level await/.test(r.stderr));
  }
}
