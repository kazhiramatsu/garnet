import { Buffer } from "node:buffer";
import { EventEmitter } from "node:events";
console.log(Buffer.from("hello"));
console.log([Buffer.from("hi")], { b: Buffer.alloc(3) });
console.log(new URL("https://example.com/a?b=1#c"));
console.log(new URLSearchParams("a=1&b=2"));
console.log(new TextEncoder(), new TextDecoder());
console.log(new AbortController().signal);
console.log(new Headers({ "content-type": "text/plain" }));
console.log(new EventEmitter());
console.log([1, 2, 3].values(), new Map([[1, 2]]).entries(), new Set([1]).values());
function* g() { yield 1; }
console.log(g());
console.log(new Request("https://example.com/x"));
console.log(new Response("body"));
