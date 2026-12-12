// P1 (pre-existing?): a parameter typed as a class receives undefined
class C { items: number[] = [1]; n: number = 5; }
function g(c: C): number { return c.n; }
function h(c: C): number { return c.items.length; }
const arr: C[] = [];
try { console.log(g(arr[0]!)); } catch (e) { console.log("caught g", (e as Error).constructor.name); }
try { console.log(h(arr[0]!)); } catch (e) { console.log("caught h", (e as Error).constructor.name); }
console.log(g(new C()), h(new C()));
