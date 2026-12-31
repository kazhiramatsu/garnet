// What an array, a typed array or a Map is given by a name leaves the fields of that name alone, and what the program's own
// classes are given does not.
const m = new Map<string, number>([["a", 2]]);
const show = (n: number): string => `${n} ${typeof n}`;
class Table {
  length: number;
  size = 0;
  last = -1;
  constructor(length: number) { this.length = length; }
  set(at: number, value: number): string { this.last = value; return show(at) + " " + show(value); }
  push(n: number): string { this.last = n; return show(n); }
}
function count(t: Table): string { let s = ""; for (let i = 0; i < t.length; i++) s += i; return s + show(t.length); }
const t = new Table(3);
const list: number[] = [1, 2, 3, 4];
list.length = m.get("a")!;
console.log(1, list, count(t), t.set(1, 2), t.push(3), show(t.last));
const bytes = new Uint8Array(4);
const from: number[] = [m.get("a")!];
bytes.set(from, m.get("none")!);
list.push(m.get("none")!);
console.log(2, bytes, list, t.set(1, 2), show(t.last));
// the same names on a variable that is a Table where it is read, on an any, on an interface
let either: Table | number[] = list;
const ask = (pick: boolean): Table | number[] => (pick ? t : list);
const other = ask(true);
if (!Array.isArray(other)) {
  other.length = m.get("none")!;
  console.log(3, other.push(m.get("none")!), show(t.last));
}
console.log(4, count(t), show(t.length));
either = t;
either.length = 2;
(either as Table).length = m.get("b")!;
console.log(5, show(t.length), show(either.length));
const loose: any = t;
loose.length = 1;
loose.set(m.get("none"), m.get("a"));
console.log(6, count(t), show(t.last), loose.push(undefined), show(t.last));
interface Sized { length: number }
function clear(s: Sized): void { s.length = m.get("none")!; }
const u = new Table(5);
clear(u);
console.log(7, show(u.length), count(u));
const v = new Table(6);
(v as unknown as number[]).length = m.get("none")!;
console.log(8, show(v.length));
