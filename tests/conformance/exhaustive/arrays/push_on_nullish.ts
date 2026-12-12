// A typed push or unshift on undefined or null names the method it could not read, as V8 does (the runtime's
// coercibility test threw first, without the name).
function attempt(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    return (e as Error).constructor.name + ": " + (e as Error).message;
  }
}
class Memo {
  cache: string[] | undefined = undefined;
  hits: number[] | null = null;
}
const memo = new Memo();
console.log(attempt(() => memo.cache!.push("x")));
console.log(attempt(() => memo.hits!.push(1, 2)));
console.log(attempt(() => memo.cache!.unshift("x")));
console.log(attempt(() => {
  memo.hits!.push(3);
  return "pushed";
}));
let list: number[] | undefined;
console.log(attempt(() => list!.push(1)), attempt(() => list!.unshift(1)));
list = [];
console.log(attempt(() => list!.push(1)), attempt(() => list!.unshift(0)), list.join(","));
