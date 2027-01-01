// `Object.defineProperty(C, "m", d)` on a class's own static: a member that the class already had kept its first value
// (silently), and a new one was missing in `Object.getOwnPropertyNames(C)`. An accessor stands in the order of names
// where its first half is written. Session 382.
class St { static s(): string { return "s"; } static k = 1; } const any: any = St;
Object.defineProperty(St, "s", { value: () => "df", configurable: true, writable: true }); console.log(St.s(), any.s(), any["s"](), Object.getOwnPropertyDescriptor(St, "s")!.value()); 
Object.defineProperty(St, "k", { value: 5, configurable: true, writable: true, enumerable: true }); console.log(St.k, any.k, any["k"]);
class Un { static s(): string { return "s"; } } Object.defineProperty(Un, "s", { value: () => "df", configurable: true, writable: true }); console.log((Un as any).s(), Un.s());
Object.defineProperty(Un, "nw", { value: 3 }); console.log((Un as any).nw, Object.getOwnPropertyNames(Un).join());
class Ac { static get g(): number { return 1; } static set g(v: number) { console.log("set", v); } static m(): string { return "m"; } } const ac: any = Ac;
Object.defineProperty(Ac, "g", { get: () => 7, configurable: true }); console.log(Ac.g, ac.g); Object.defineProperty(Ac, "name", { value: "Renamed" }); console.log(Ac.name, Ac.length, Object.getOwnPropertyNames(Ac).join());
Object.defineProperties(Ac, { m: { value: () => "M" }, z: { value: 1, enumerable: true } }); console.log(Ac.m(), ac.z, Object.keys(Ac).join()); try { ac.z = 2; } catch (e) { console.log((e as Error).name); } try { Object.defineProperty(Ac, "z", { value: 5 }); } catch (e) { console.log((e as Error).name); }
class Kid extends Ac {} console.log(Kid.m(), (Kid as any).z, Object.prototype.hasOwnProperty.call(Kid, "z"), Reflect.defineProperty(Kid, "z", { value: 9 }), (Kid as any).z, ac.z); class Em {} Object.defineProperty(Em, "q", { value: 1 }); console.log((Em as any).q, Object.getOwnPropertyNames(Em).join());
class Order { static get g(): number { return 1; } static m(): string { return "m"; } static f = 1; static get h(): number { return 1; } get a(): number { return 1; } b(): void {} get c(): number { return 1; } set c(v: number) {} d(): void {} set a(v: number) {} *e(): Generator<number> {} async z(): Promise<void> {} }
console.log(Object.getOwnPropertyNames(Order).join(), Object.getOwnPropertyNames(Order.prototype).join()); class Sub extends Order { b(): void {} get x(): number { return 1; } a2(): void {} } console.log(Object.getOwnPropertyNames(Sub.prototype).join(), Object.getOwnPropertyNames(Sub).join());
const k = "dyn"; class Dy { a(): void {} [k](): void {} get [k + "g"](): number { return 1; } [Symbol.iterator](): any {} z(): void {} 5(): void {} static [k](): void {} static q(): void {} } console.log(Reflect.ownKeys(Dy.prototype).map(String).join(), Reflect.ownKeys(Dy).map(String).join());
const o = { get g() { return 1; }, m() {}, f: 1, get h() { return 1; }, set g(v) {}, 7: 1, a: 2 }; console.log(Object.getOwnPropertyNames(o).join());
export {};
