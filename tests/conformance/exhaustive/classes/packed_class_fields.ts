// Reflection follows declaration order even when adjacent enum slots move past
// eight-byte slots. Exercise both static allocation and new through a class value.
enum Tag { Low = -2147483648, High = 2147483647 }
class BaseFields {
  tag: Tag;
  enabled: boolean;
  wide: number;
  next: Tag;
  constructor(tag: Tag) {
    this.tag = tag;
    this.enabled = true;
    this.wide = 1099511627777;
    this.next = Tag.High;
  }
}
class TailFields extends BaseFields {
  last: Tag;
  constructor(tag: Tag) { super(tag); this.last = Tag.Low; }
}
function allocate(C: new (tag: Tag) => TailFields): TailFields { return new C(Tag.High); }
function read(o: any, key: string): any { return o[key]; }
function write(o: any, key: string, value: any): void { o[key] = value; }
function main(): void {
  for (const row of [new TailFields(Tag.Low), allocate(TailFields)]) {
    console.log(Object.keys(row).join(","), JSON.stringify(row));
    write(row, "tag", Tag.Low);
    write(row, "next", Tag.Low);
    write(row, "last", Tag.High);
    console.log(row.tag, row.next, row.last, row.wide, row.enabled);
    row.wide = -1099511627777;
    console.log(read(row, "wide"), read(row, "last"));
    write(row, "wide", 4294967297);
    console.log(row.wide, Object.values(row).join(","));
  }
}
main();
