// a callback that throws leaves the rest of its phase to run
const order: string[] = [];
process.on("unhandledRejection", (r: unknown, p: Promise<unknown>) => { order.push("rejected " + String(r) + " " + (p instanceof Promise)); });
process.on("uncaughtException", (e: Error) => { order.push("uncaught " + e.message); });
Promise.reject(new Error("p")); Promise.reject("q");
let b: any;
setImmediate(() => { order.push("a"); clearImmediate(b as any); setImmediate(() => order.push("next")); throw new Error("from an immediate"); });
b = setImmediate(() => order.push("cleared"));
setImmediate(() => { order.push("c"); process.nextTick(() => { order.push("tick"); throw new Error("from a tick"); }); });
setImmediate(() => order.push("d"));
setTimeout(() => { console.log(order.join("\n")); process.exit(3); }, 20);
process.on("exit", (c) => console.log("exit", c));
export {};
