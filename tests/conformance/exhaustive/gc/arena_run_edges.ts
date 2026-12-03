// Split active runs around each arena at different cell starts. Keep the
// sized nodes and their payloads through later allocations and collections.
import { arena } from "garnet:arena";

class Entry {
  constructor(readonly value: number, readonly label: string, readonly items: number[]) {}
}

function entries(start: number, count: number): Entry[] {
  const result: Entry[] = [];
  for (let i = 0; i < count; i++) {
    const n = start + i;
    result.push(new Entry(n, "entry-" + n, [n, n + 1]));
  }
  return result;
}

function* batches(): Generator<Entry[]> {
  for (const count of [1, 63, 64, 65, 127, 128, 129, 1025]) {
    yield entries(count, 3);
    yield arena(() => entries(count, count));
  }
}

const saved: Entry[][] = [];
for (const batch of batches()) saved.push(batch);
let total = 0;
for (const batch of saved) {
  for (const entry of batch) total += entry.value + entry.label.length + entry.items[1]!;
}
console.log(saved.length, total);
