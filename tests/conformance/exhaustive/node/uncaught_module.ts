// a throw of the module itself: what was set up before it goes on
process.on("uncaughtException", (e: unknown, origin: string) => { console.log("uncaught", String(e), origin); });
process.on("exit", (c) => console.log("exit", c));
setTimeout(() => console.log("timer"), 1);
Promise.resolve().then(() => console.log("job"));
function f(): void { throw new RangeError("module"); }
f();
console.log("not reached");
export {};
