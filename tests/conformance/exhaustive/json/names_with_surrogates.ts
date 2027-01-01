// A name with a surrogate alone reaches toJSON, a replacer and Object.keys as it is.
const o: any = { "\ud800k": 1, "é": 2, "日": 3 }; for (const k of Object.keys(o)) console.log(k.length, k.charCodeAt(0)); for (const k in o) console.log(k.charCodeAt(0)); console.log(Object.entries(o)[0][0].charCodeAt(0), Reflect.ownKeys(o)[0] === "\ud800k", Object.getOwnPropertyNames(o)[0] === "\ud800k");
new Proxy(o, { get(t, k) { console.log((k as string).charCodeAt(0)); return 1; } })["\ud800k"];
export {};
