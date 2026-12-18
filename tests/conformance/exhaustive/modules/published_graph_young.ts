// `publish(graph)` in a process without isolates freezes and flags the cells where they are; a young one is
// still the next minor collection's to mark and promote. The young filter of the marker skipped every
// published cell (right for the isolates, whose published cells are in shared blocks): the graph was freed
// under its owner, and `g.list` read another array's elements after some allocation.
import { publish, isPublished } from "garnet:shared";

class Node2 { constructor(public name: string, public kids: Node2[]) {} }

function build(seed: number): { list: number[]; inner: { text: string; n: Node2 }; m: Map<string, number[]> } {
  const kids: Node2[] = [];
  for (let i = 0; i < 5; i++) kids.push(new Node2("kid" + (seed + i), []));
  const m = new Map<string, number[]>();
  for (let i = 0; i < 4; i++) m.set("key" + i, [i, i * 2, i * 3]);
  return { list: [seed, seed + 1, seed + 2], inner: { text: "text-" + seed + "-" + "x".repeat(20), n: new Node2("root" + seed, kids) }, m };
}

function churn(n: number): number {
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const t = { a: i, b: [i, i + 1, i + 2], c: "s" + i };
    acc += t.b.length + t.c.length;
  }
  return acc;
}

function main() {
  const g = publish(build(7));
  console.log(isPublished(g), isPublished(g.inner), isPublished(g.list));
  const c = churn(200000);
  console.log(c);
  console.log(g.list.join(","), g.inner.text, g.inner.n.name, g.inner.n.kids.map(k => k.name).join("|"));
  let s = "";
  g.m.forEach((v, k) => { s += k + "=" + v.join("+") + ";"; });
  console.log(s);
  churn(200000);
  console.log(JSON.stringify(g.list), g.inner.n.kids.length, g.m.size);
}
main();
