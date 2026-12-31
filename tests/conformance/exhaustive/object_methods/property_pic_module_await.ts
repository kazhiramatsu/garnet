// The same in a module with a top-level await: its loops are cut into the states of a machine.
const objects: any[] = [{ x: 1 }, { p: 0, x: 2 }, { x: "three", p: 0 }];
let text = "";
for (let i = 0; i < 12; i++) {
  if (i === 6) objects[0] = { get x() { return "got"; } };
  const o = await Promise.resolve(objects[i % 3]);
  text += o.x + " ";
  o.seen = (o.seen ?? 0) + 1;
}
let plain = 0;
for (let i = 0; i < 12; i++) plain += objects[i % 3].seen;
console.log(text, plain, JSON.stringify(objects));
export {};
