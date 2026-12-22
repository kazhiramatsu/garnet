// `youngBudget(mb)` asks for a larger young generation (docs/full_gc_pacing_design.md, "A program's own
// request"): the cells made before the request and after it, a request that would lower the budget, and a
// number that is none, keep every live value and change nothing a program sees.
import { publish, youngBudget } from "garnet:shared";

class Item {
  next: Item | undefined;
  constructor(public id: number, public label: string) {}
}

function chain(from: number, count: number): Item {
  const head = new Item(from, "item" + from);
  let last = head;
  for (let i = 1; i < count; i++) {
    const item = new Item(from + i, "item" + (from + i));
    last.next = item;
    last = item;
  }
  return head;
}

function sum(head: Item): string {
  let ids = 0;
  let units = 0;
  let count = 0;
  for (let item: Item | undefined = head; item !== undefined; item = item.next) {
    ids += item.id;
    units += item.label.length;
    count++;
  }
  return count + "/" + ids + "/" + units;
}

function churn(count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) total += [i, i + 1, "s" + i].length;
  return total;
}

function main() {
  const before = chain(1, 2000);
  const shared = publish({ names: ["a", "b", "c"], first: { id: 7 } });
  console.log(churn(100000));
  youngBudget(64);
  const after = chain(5000, 20000);
  const byId = new Map<number, Item>();
  for (let item: Item | undefined = after; item !== undefined; item = item.next) byId.set(item.id, item);
  console.log(churn(200000), sum(before), sum(after), byId.size, byId.get(24999)?.label);
  youngBudget(1);
  youngBudget(0);
  youngBudget(NaN);
  youngBudget(-5);
  console.log(churn(100000), sum(before), sum(after), shared.names.join(""), shared.first.id);
}
main();
