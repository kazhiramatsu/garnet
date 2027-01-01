// A method of the library's prototypes that the program replaces while it runs (`Array.prototype.map = f`, a spy, a
// descriptor): a call on a value of that type ran the library's own. A polyfill that asks first leaves it. Session 382.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
function patch(proto: any, name: string, f: any, run: () => unknown): unknown { const old = proto[name]; proto[name] = f; try { return run(); } finally { proto[name] = old; } }
t("array push", () => { const o = Array.prototype.push; (Array.prototype as any).push = function (x: number) { return o.call(this, x * 2); }; const a = [1]; a.push(2); const r = a.push(3) + 1; Array.prototype.push = o; return a.join() + r; });
t("array map", () => { const o = Array.prototype.map; Array.prototype.map = function () { return ["m"] as any; }; const r = [1].map((x) => x + 1); Array.prototype.map = o; return r.join() + [1].map((x) => x + 1).join(); });
t("array forEach", () => { const o = Array.prototype.forEach; let n = 0; Array.prototype.forEach = function (f: any) { n++; return o.call(this, f); }; [1, 2].forEach((x) => { n += x; }); Array.prototype.forEach = o; return n; });
t("array indexOf", () => { const o = Array.prototype.indexOf; (Array.prototype as any).indexOf = () => "at"; const r = [1].indexOf(1) + 1; Array.prototype.indexOf = o; return r; });
t("string trim", () => { const o = String.prototype.trim; String.prototype.trim = () => "T"; const r = " a ".trim() + `${1}`.trim(); String.prototype.trim = o; return r; });
t("string charCodeAt", () => { const o = String.prototype.charCodeAt; String.prototype.charCodeAt = () => 7; const r = "a".charCodeAt(0) * 2; String.prototype.charCodeAt = o; return r; });
t("string replace", () => { const o = String.prototype.replace; (String.prototype as any).replace = () => "R"; const r = "abc".replace(/b/, "x") + "abc".replace("b", "x"); String.prototype.replace = o; return r; });
t("map get", () => { const o = Map.prototype.get; Map.prototype.get = () => 9; const r = new Map([[1, 2]]).get(1)! + 1; Map.prototype.get = o; return r; });
t("set has", () => { const o = Set.prototype.has; Set.prototype.has = () => true; const r = new Set([1]).has(5); Set.prototype.has = o; return r; });
t("number toFixed", () => { const o = Number.prototype.toFixed; Number.prototype.toFixed = () => "F"; const r = (1.5).toFixed(1); Number.prototype.toFixed = o; return r; });
t("number toString", () => { const o = Number.prototype.toString; Number.prototype.toString = () => "N"; const r = (1.5).toString() + `${1.5}` + String(2) + ("" + 3); Number.prototype.toString = o; return r; });
t("date getTime", () => { const o = Date.prototype.getTime; Date.prototype.getTime = () => 77; const r = new Date(5).getTime() + 1; Date.prototype.getTime = o; return r; });
t("date toISOString", () => { const o = Date.prototype.toISOString; Date.prototype.toISOString = () => "iso"; const r = new Date(5).toISOString(); Date.prototype.toISOString = o; return r; });
t("regexp test", () => { const o = RegExp.prototype.test; RegExp.prototype.test = () => true; const re = /q/; const r = [re.test("a"), /z/.test("a")]; RegExp.prototype.test = o; return r.join(); });
t("ta fill", () => { const o = Uint8Array.prototype.fill; (Uint8Array.prototype as any).fill = () => "fill"; const r = new Uint8Array(2).fill(1); Uint8Array.prototype.fill = o; return r; });
t("object toString", () => { const o = Object.prototype.toString; Object.prototype.toString = () => "OBJ"; const r = ({ a: 1 }).toString() + `${{}}`; Object.prototype.toString = o; return r; });
t("function call", () => { const o = Function.prototype.call; (Function.prototype as any).call = () => "FC"; const f = (): number => 1; const r = f.call(null); Function.prototype.call = o; return r; });
t("promise then", () => { const o = Promise.prototype.then; let n = 0; (Promise.prototype as any).then = function (a: any, b: any) { n++; return o.call(this, a, b); }; void Promise.resolve(1).then((x) => x); Promise.prototype.then = o; return n; });
t("defineProperty", () => { const o = (Array.prototype as any).at; Object.defineProperty(Array.prototype, "at", { value: () => "AT", configurable: true, writable: true }); const r = ([1] as any).at(0); Object.defineProperty(Array.prototype, "at", { value: o, configurable: true, writable: true }); return r; });
t("computed", () => patch(Array.prototype, "join", () => "J", () => [1, 2].join()));
if (!Array.prototype.includes) { Array.prototype.includes = () => false; } t("polyfill", () => [1].includes(1)); (Array.prototype as any).last = function (this: number[]) { return this[this.length - 1]; }; t("new method", () => ([1, 2, 3] as any).last());
export {};
