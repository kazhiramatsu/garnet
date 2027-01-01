process.on("uncaughtExceptionMonitor", (e: Error, origin: string) => { console.log("monitor", e.message, origin); });
process.on("uncaughtException", (e: any, origin: string) => { console.log("uncaught", e.name, e.code, e.message, origin); });
Promise.reject(new Error("one")); Promise.reject(5); Promise.reject({ a: 1 }); Promise.reject(undefined);
setTimeout(() => { Promise.reject(new TypeError("late")); }, 2);
setTimeout(() => console.log("still"), 10);
export {};
