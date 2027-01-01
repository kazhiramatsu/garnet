process.on("unhandledRejection", (r: Error) => console.log("UR", r.message));
process.on("uncaughtException", (r: Error, o: string) => console.log("UE", r.message, o));
await null;
process.nextTick(() => console.log("tick"));
let p = Promise.resolve(); for (let i = 0; i < 12; i++) p = p.then(() => console.log("j" + i));
Promise.reject(new Error("before"));
throw new Error("m");
