// A computed member name whose type goes through an instantiation of the interface it is in: the interface's
// table of members is made again while the name is bound, and what was read off the first table (the members'
// positions) no longer covers it. A path that looks the missing property up by such positions accepts the
// assignment below; TS2741 is due.
export {};
declare const inst: I<number>;
interface I<T> { key: 'a'; [inst.key]: T }
declare const e: { key: 'a' };
const z: I<string> = e;
