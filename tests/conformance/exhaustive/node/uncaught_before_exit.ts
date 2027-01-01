let n = 0; process.on("uncaughtException", (r: Error, o: string) => console.log("UE", r.message, o));
process.on("beforeExit", (c) => { if (n++ < 2) { console.log("beforeExit", c); throw new Error("in beforeExit"); } });
process.on("exit", (c) => { console.log("exit", c); });
export {};
