// What JSON.stringify says of a cycle: where it starts, the first steps, the last one and the one that closes it.
const t = (n: string, f: () => any): void => { try { f(); console.log(n, "no"); } catch (e) { console.log(n, (e as Error).message); } };
const a: any = {}; a[""] = a; t("empty", () => JSON.stringify(a));
const n: any = Object.create(null); n.x = { y: n }; t("nullproto", () => JSON.stringify(n));
class K { [k: string]: any } const k = new K(); k["q'z"] = { 5: k }; t("class", () => JSON.stringify(k));
const sym: any = { l1: { l2: { l3: { l4: {} } } } }; sym.l1.l2.l3.l4.back = sym.l1; t("inner", () => JSON.stringify(sym));
const arr: any[] = [1, [2, { a: [0] }]]; arr[1][1].a.push(arr[1]); t("arr", () => JSON.stringify(arr));
const rp: any = { a: { b: 1 } }; t("replacer", () => JSON.stringify(rp, (key, v) => key === "b" ? rp : v));
const tj: any = { w: { toJSON() { return tj; } } }; t("tojson", () => JSON.stringify(tj));
const al: any = { a: { c: 1 } }; al.a.b = al; t("allow", () => JSON.stringify(al, ["a", "b"]));
const px: any = new Proxy({ z: null as any }, {}); px.z = px; t("proxy", () => JSON.stringify(px));
const pa: any = new Proxy([] as any[], {}); pa.push([pa]); t("proxyarr", () => JSON.stringify(pa));
const f: any = { constructor: 5 }; f.m = f; t("ctor", () => JSON.stringify(f));
const w: any = { m: new Map() }; w.m.zz = w; t("map", () => JSON.stringify(w));
class L { next: L | null = null; v = 1; items: L[] = []; } const l1 = new L(), l2 = new L(); l1.next = l2; l2.items.push(l1); t("typed", () => JSON.stringify(l1));
const deep: any = {}; let c = deep; for (let i = 0; i < 1500; i++) { c.n = {}; c = c.n; } c.up = deep; t("deep", () => JSON.stringify(deep));
const uni: any = {}; uni["日本"] = [uni]; t("uni", () => JSON.stringify(uni));
t("date", () => JSON.stringify({ d: new Date(NaN), b: { toJSON: (key: string) => key } }));
// past 1024 levels, entered in the middle
const head: any = { n: null as any }; let end = head; for (let i = 0; i < 5000; i++) { const nx: any = { i }; end[i % 3 === 0 ? "a" : "b"] = nx; end = nx; } let mid = head.n; mid = head.a ?? head.b; for (let i = 0; i < 1999; i++) mid = mid.a ?? mid.b; end.back = mid;
try { JSON.stringify(head); } catch (e) { console.log((e as Error).name, (e as Error).message); }
const keep: string[] = []; for (let i = 0; i < 300; i++) { const o: any = { k: "x".repeat(300), i }; o.list = [[1, o]]; try { JSON.stringify(o, null, 2); } catch (e) { keep.push((e as Error).message); } } console.log(keep.length, new Set(keep).size, keep[0]);
const long: any = {}; long["k".repeat(400)] = long; try { JSON.stringify(long); } catch (e) { console.log((e as Error).message.length); }
export {};
