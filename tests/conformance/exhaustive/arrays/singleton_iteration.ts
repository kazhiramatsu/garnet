// A constructor of a singleton list and a loop over it have to agree about
// when getters run, and about whether the returned list can change.
const none: number[] = [];
let visits = 0;
class Group {
  first: number | undefined;
  rest: number[] | undefined;
  constructor(first: number | undefined, rest: number[] | undefined) {
    this.first = first;
    this.rest = rest;
  }
  get many(): number[] | undefined {
    visits++;
    return this.rest;
  }
}
function members(group: Group): readonly number[] {
  const first = group.first;
  if (first === undefined) return none;
  const more = group.many;
  return more !== undefined ? more : [first];
}
function walk(group: Group): string {
  let text = "";
  for (const item of members(group)) {
    if (item < 0) continue;
    if (item === 9) break;
    text += item + ",";
    if (item === 2) group.rest!.push(7);
    group.first = 50;
  }
  return text;
}
function retained(group: Group): number[] {
  const saved = members(group);
  for (const item of saved) console.log("saved", item);
  return saved as number[];
}
function repeated(groups: Group[]): number {
  let count = 0;
  for (const group of groups) {
    for (const item of members(group)) count += item;
  }
  return count;
}
const absent = new Group(undefined, [1]);
const single = new Group(3, undefined);
const multiple = new Group(1, [1, 2, -3]);
console.log(walk(absent), visits, walk(single), visits);
console.log(walk(multiple), walk(new Group(0, [9, 2])), multiple.rest!.length, visits);
console.log(repeated([single, multiple, absent, multiple, single]), visits);
const saved = retained(single);
console.log(saved === members(single), saved[0], visits);
