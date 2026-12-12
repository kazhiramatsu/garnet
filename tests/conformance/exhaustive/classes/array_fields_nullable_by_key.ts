// An array field whose declaration allows undefined (`T[] | undefined`) and that every store the program
// shows gives an array: a store the compiler does not see may still store what the declaration allows
// (`Object.assign(this, options)` with an option left out), and the read after it throws as V8's does.
// (The field's level stops at "an array, undefined or null": the first form of array fields took it for
// always an array and refused the undefined, Session 373.)
interface Options {
  tags?: string[];
  rows?: number[];
}
class View {
  tags: string[] | undefined = ["a"];
  rows: number[] | undefined = [1, 2];
  constructor(options: Options) {
    Object.assign(this, options);
  }
  tagCount(): number {
    return this.tags === undefined ? -1 : this.tags.length;
  }
  rowSum(): number {
    let t = 0;
    for (const r of this.rows!) t += r;
    return t;
  }
}
function poke(o: object, k: string, v: unknown): void {
  (o as Record<string, unknown>)[k] = v;
}
function attempt(f: () => unknown): string {
  try {
    return String(f());
  } catch (e) {
    return (e as Error).constructor.name;
  }
}
const kept = new View({});
const cleared = new View({ tags: undefined, rows: undefined });
const given = new View({ tags: ["x", "y", "z"], rows: [5] });
console.log(kept.tagCount(), attempt(() => kept.rowSum()));
console.log(cleared.tagCount(), attempt(() => cleared.rowSum()));
console.log(given.tagCount(), attempt(() => given.rowSum()));
poke(kept, "tags", undefined);
poke(kept, "rows", [9, 9]);
console.log(kept.tagCount(), attempt(() => kept.rowSum()));
