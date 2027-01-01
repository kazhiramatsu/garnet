// A Proxy whose trap answers a text where the type says number, and a text behind a function's length.
const say = (label: string, x: unknown): void => console.log(label, typeof x, String(x));
const proxied = new Proxy({ size: 1 }, { get: (_t, k) => (k === "size" ? "7" : undefined) as any });
say("proxy", proxied.size); console.log(proxied.size + 1, (proxied.size as number) * 2);
const behind = (x: any): any => x;
const named = behind({ length: "q" }) as (x: number) => number; say("length", named.length);
const keyed = new Proxy({} as Record<string, number>, { get: (_t, k) => String(k) as any }); say("keyed", keyed.size); console.log(keyed.size + 1, keyed["a" + 1] + 1);
export {};
