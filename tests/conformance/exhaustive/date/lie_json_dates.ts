// a Date out of JSON is a string: it has no method of a Date's (V8: a TypeError)
interface User { name: string; created: Date; seen: Date | null }
const u = JSON.parse('{"name":"a","created":"2020-01-02T03:04:05.000Z","seen":null}') as User;
const says = (name: string, f: () => unknown): void => { try { console.log(name, f()); } catch (e) { console.log(name, e instanceof TypeError); } };
says("getTime", () => u.created.getTime()); says("valueOf", () => u.created.valueOf()); says("getFullYear", () => u.created.getFullYear()); says("getUTCDay", () => u.created.getUTCDay());
says("toISOString", () => u.created.toISOString()); says("toUTCString", () => u.created.toUTCString()); says("toJSON", () => u.created.toJSON()); says("null", () => u.seen!.getTime());
const d = new Date(u.created); says("made one", () => [d.getTime(), d.toISOString(), d.getUTCFullYear()].join());
const none = new Date(NaN); says("an invalid one", () => [none.getTime(), none.getFullYear(), none.toJSON()].join());
says("toISOString of it", () => { try { none.toISOString(); return "no error"; } catch (e) { return e instanceof RangeError; } });
export {};
