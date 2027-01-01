process.on("unhandledRejection", (r: Error) => { console.log("unhandled", r.message); });
process.on("rejectionHandled", (p: Promise<unknown>) => { console.log("later", p === a, p === b, p instanceof Promise); });
const a = Promise.reject(new Error("a")); const b = Promise.reject(new Error("b"));
setTimeout(() => { b.catch((e) => console.log("caught", e.message)); }, 3);
setTimeout(() => { a.then(() => 1, (e) => console.log("caught", e.message)); }, 6);
export {};
