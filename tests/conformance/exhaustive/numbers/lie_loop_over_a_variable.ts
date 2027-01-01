// for..of and for..in over a variable or a property that is there already, typed number, from something that holds texts.
let m = 8; const rd = (): string => `${m + 1}`;
for (m as any in { z: 1 }) {} console.log(rd());
for (m of [["5"]].flat() as any[]) {} console.log(rd());
for (m of new Map<string, any>([["a", "5"]]).values()) {} console.log(rd());
for (m of new Set<any>(["7"])) {} console.log(rd());
const o: { a: number } = { a: 8 }; const ro = (): string => `${o.a + 1}`;
for (o.a of new Set<any>(["7"])) {} console.log(ro());
for (o.a of ["6"] as any[]) {} console.log(ro());
for ([o.a] of [["5"]] as any[]) {} console.log(ro());
for (const [k, v] of Object.entries({ a: "4" } as any)) { o.a = v as any; } console.log(ro());
const g = async (): Promise<void> => { for await (m of (async function* (): AsyncGenerator<any> { yield "3"; })()) {} console.log(rd()); }; await g();
export {};
