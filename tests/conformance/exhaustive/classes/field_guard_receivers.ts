class Pair {
  left = "class-left";
  right = "class-right";
}

function fields(value: unknown): string {
  return [(value as Pair).left, (value as Pair).right].join("|");
}

function copyField(value: unknown): void {
  (value as Pair).right = (value as Pair).left;
}

function relinkBetween(value: unknown): string {
  const left = (value as Pair).left;
  Object.setPrototypeOf(value as object, null);
  return [left, (value as Pair).right].join("|");
}

function main(): void {
  for (const value of [new Pair(), {}, { right: "own-right" }, "text", false]) {
    console.log(fields(value));
  }
  const foreign = { get left() { this.right = "changed"; return "getter"; }, right: "old" };
  console.log(fields(foreign));
  copyField(foreign);
  console.log(foreign.right);
  const instance = new Pair();
  copyField(instance);
  console.log(instance.right);
  Object.freeze(instance);
  try { copyField(instance); } catch (e) { console.log((e as Error).name); }
  console.log(relinkBetween(new Pair()), relinkBetween({ right: "after" }));
}
main();
