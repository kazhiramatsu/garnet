// The same through import(): the walk is the runtime's. A member asked for while its cycle awaits, a cycle entered at
// another member, two cycles one behind the other, and a root that fails after its await: what waits for it never runs.
const ask = async (name: string, p: Promise<unknown>): Promise<void> => {
  try { await p; console.log("got", name); } catch (e) { console.log("failed", name, (e as Error).message); }
};
await ask("graph", import("./graph"));
await ask("leaf", import("./leaf"));
await Promise.all([ask("outer", import("./outer")), ask("inner2", import("./inner2"))]);
await ask("broken", import("./brokenObserver"));
// (Node 25 aborts in V8 when a member of the failed cycle is imported again: "Check failed: module->status()")
await ask("broken again", import("./brokenObserver"));
await ask("early", import("./early"));
await ask("early again", import("./early"));
console.log("end");
