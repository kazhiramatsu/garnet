// `hasOwnProperty` of an object whose data names a property so: V8 calls the property, a TypeError; garnet answers the question. What
// the program itself spells is seen (exporter.ts `definesHasOwn`), a name that comes with the data is not (here it is put together).
const says = (name: string, f: () => unknown): void => { try { f(); console.log(name, "answered"); } catch (e) { console.log(name, e instanceof TypeError); } };
const j: any = JSON.parse('{"hasOwnPrope' + 'rty":1,"isPrototypeOf":2}');
says("out of JSON", () => j.hasOwnProperty("isPrototypeOf"));
export {};
