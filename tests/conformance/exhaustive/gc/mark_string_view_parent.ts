// Keep the view and a BigInt at the bottom of a chain deeper than the
// marker's recursion limit. Only the view retains the dynamic flat string.
function makeChain(n: number): any {
  const parent = "left-" + n + "-abcdefghijklmnopqrstuvwxyz-right";
  let head: any = { text: parent.slice(5, -6), value: BigInt(n) };
  for (let i = 0; i < 300; i++) head = { next: head };
  return head;
}

const chains: any[] = [];
for (let i = 0; i < 8; i++) chains.push(makeChain(i + 10));
for (const root of chains) {
  let leaf = root;
  for (let i = 0; i < 300; i++) leaf = leaf.next;
  console.log(leaf.text, String(leaf.value));
}
