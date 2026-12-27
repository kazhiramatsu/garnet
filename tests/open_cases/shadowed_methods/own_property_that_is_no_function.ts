// An own property shadows the prototype's method whatever it holds: a call of it is a TypeError in V8. A dynamic call
// here goes on to the method (`ts_method_lookup_dyn_ic` reads the field's key, then the method's, and tells a property
// that holds no function from none at all only for an instance with properties of its own beside the struct).
const says = (name: string, f: () => unknown): void => { try { f(); console.log(name, "answered"); } catch (e) { console.log(name, e instanceof TypeError); } };
class A { m(): string { return "m"; } }
const a: any = new A(); a.m = null; says("an instance", () => a.m());
const j: any = JSON.parse('{"hasOwnProperty":1,"isPrototypeOf":2}'); says("out of JSON", () => j.isPrototypeOf({}));
says("hasOwnProperty", () => j.hasOwnProperty("isPrototypeOf"));
class F { toString: any = 7; } says("a field", () => (new F() as any).toString());
export {};
