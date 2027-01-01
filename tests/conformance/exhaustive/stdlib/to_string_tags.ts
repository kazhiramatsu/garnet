// Object.prototype.toString of the host's objects.
const u = new URL("http://a/b?x=1"); const t = (v: any): string => Object.prototype.toString.call(v);
console.log(t(u), t(u.searchParams), t(globalThis), t(console), t(Math), t(JSON));
console.log(u.href, JSON.stringify(u));
console.log((globalThis as any)[Symbol.toStringTag], (console as any)[Symbol.toStringTag], (u as any)[Symbol.toStringTag]);
export {};
