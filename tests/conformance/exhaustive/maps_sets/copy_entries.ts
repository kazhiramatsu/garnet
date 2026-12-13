// A copy preserves key identity and order, and owns its dense and lookup tables.
function main(): void {
  const numbers = new Map<number, number>();
  const strings = new Map<string, number>();
  for (let i = 0; i < 320; i++) { numbers.set(i, i + 50); strings.set("key" + i, i); }
  const copy = new Map(numbers);
  const names = new Map(strings);
  numbers.delete(3);
  strings.clear();
  copy.set(4, 500).set(NaN, 23).set(-0, 88);
  names.set("key3", 44);
  console.log(numbers.get(4), copy.get(3), copy.get(0), copy.get(NaN), copy.size);
  console.log(strings.size, names.size, names.get("key3"), names.get("key319"));
  for (let i = 0; i < 320; i += 5) names.delete("key" + i);
  const holes = new Map(names);
  names.clear();
  names.set("only", 1);
  console.log([...holes.keys()].join(","), holes.get("key15"), holes.get("key16"));
  console.log([...new Map(names)]);
  const obj = { x: 1 };
  const objects = new Map<object, object>();
  objects.set(obj, obj);
  const other = new Map(objects);
  objects.clear();
  console.log(other.get(obj) === obj, other.size);

  // A custom iterator must be opened once, even on a Map.
  const custom = new Map<number, number>([[1, 2]]);
  let calls = 0;
  Object.defineProperty(custom, Symbol.iterator, {
    get() {
      calls++;
      return () => [[4, 5], [6, 7]][Symbol.iterator]();
    },
  });
  console.log([...new Map(custom)], calls);
}
main();

// Either hook can change the contents of the copy.
function testHooks(): void {
  const source = new Map<number, number>([[1, 10], [2, 20]]);
  const proto = Object.getPrototypeOf(source.entries());
  const original = Object.getOwnPropertyDescriptor(proto, "next")!;
  let reads = 0;
  Object.defineProperty(proto, "next", {
    configurable: true,
    get() {
      reads++;
      return () => ({ done: true, value: undefined });
    },
  });
  const empty = new Map(source);
  Object.defineProperty(proto, "next", original);
  console.log(reads, empty.size);

  const set = Map.prototype.set;
  let adds = 0;
  Map.prototype.set = function (key, value) {
    adds++;
    return set.call(this, key, value + 1);
  };
  const changed = new Map(source);
  Map.prototype.set = set;
  console.log(adds, changed.size, changed.get(2));
}
testHooks();
