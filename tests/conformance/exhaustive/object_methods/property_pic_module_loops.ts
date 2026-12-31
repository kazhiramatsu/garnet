// A module's top-level code runs once, its loops do not: their property sites have caches as a
// function's have. Every loop below stands at the top level on purpose; what each site has seen
// changes between the rounds, so a cache that answered for the wrong object would show.
const out: string[] = [];

// four layouts, and a fifth that comes late
const objects: any[] = [
  { x: 1, y: 2 },
  { pad: 0, x: 3, y: 4 },
  { x: 5, pad: 0, y: 6 },
  { a: 0, b: 0, x: 7, y: 8 },
];
let sum = 0;
for (let i = 0; i < 40; i++) {
  if (i === 20) objects[2] = { q: 1, r: 2, s: 3, y: 60, x: 50 };
  if (i === 30) delete objects[1].x;
  const o = objects[i & 3];
  sum += (o.x ?? 1000) + o.y;
}
out.push("reads " + sum);

// an accessor in place of the data property, an inherited one, an absent one
class P { get v(): number { return 7; } }
const seen: any[] = [{ v: 1 }, { v: 1 }, { v: 1 }, Object.create({ v: 5 }), new P(), {}, "s", 4];
let reads = "";
for (let i = 0; i < 24; i++) {
  if (i === 8) Object.defineProperty(seen[1], "v", { get() { return 11; }, configurable: true });
  if (i === 16) seen[0].v = "changed";
  reads += String(seen[i % 8].v) + ",";
}
out.push(reads);

// stores: a new property, a frozen object, a setter, a change of the value's kind
const targets: any[] = [{}, { n: 1 }, Object.freeze({ n: 2 }), { set n(v: any) { out.push("set " + v); } }, [0]];
let refused = 0;
for (let i = 0; i < 10; i++) {
  try {
    targets[i % 5].n = i < 5 ? i : "s" + i;
  } catch (e) {
    refused++;
    if (!(e instanceof TypeError)) out.push("wrong error");
  }
}
out.push(refused + " " + JSON.stringify(targets[0]) + JSON.stringify(targets[1]) + targets[2].n + targets[4].n);

// computed keys, constant and not
const bag: any = { one: 1, two: 2, "": 3 };
const keys: any[] = ["one", "two", "", "three", 0, Symbol.iterator];
let got = "";
for (let i = 0; i < 12; i++) {
  if (i === 6) { bag.three = 33; bag[0] = "zero"; }
  got += String(bag[keys[i % 6]]) + "," + bag["one"] + ";";
  bag[keys[i % 2]] = i;
}
out.push(got);

// methods: of a literal, of two classes, replaced on the way
class A { name(): string { return "A"; } }
class B extends A { name(): string { return "B"; } }
const named: any[] = [new A(), new B(), { name: () => "literal" }, { name() { return "method"; } }];
let names = "";
for (let i = 0; i < 16; i++) {
  if (i === 8) (A.prototype as any).name = function () { return "A2"; };
  if (i === 12) named[2].name = () => "again";
  names += named[i % 4].name() + " ";
}
out.push(names);

// loops in loops, behind a try with a finally, and one that is left through it
let nested = 0;
for (const o of objects) {
  for (const k in o) nested += o[k] === 0 ? 1 : 0;
  let i = 0;
  while (true) {
    try {
      if (i === 3) break;
      nested += o.y;
    } finally {
      i++;
      nested += o.y > 50 ? 1 : 0;
    }
  }
}
out.push("nested " + nested);

// null and undefined at a site that has seen objects
const maybe: any[] = [{ z: 1 }, { z: 2 }, null, undefined];
for (let i = 0; i < 8; i++) {
  try {
    out.push(String(maybe[i % 4].z));
  } catch (e) {
    out.push((e as Error).message);
  }
}

for (const line of out) console.log(line);
