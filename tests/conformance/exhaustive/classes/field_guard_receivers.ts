class Pair {
  left = "class-left";
  right = "class-right";
}

function fields(value: unknown): string {
  return [(value as Pair).left, (value as Pair).right].join("|");
}

function main(): void {
  for (const value of [new Pair(), {}, { right: "own-right" }, "text", false]) {
    console.log(fields(value));
  }
}
main();
