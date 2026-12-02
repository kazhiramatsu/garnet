function values(seed: number): void {
  const data = { count: seed, other: 3 };
  const first = data.count;
  const other = data.other;
  const second = data.count;
  console.log(first, other, second);
  data.count = 5;
  console.log(data.count, data.count);
}

function main(): void {
  values(11);
  let calls = 0;
  const object = { get g() { return ++calls; } };
  console.log(object.g + object.g, calls);
  const data = { amount: 2 };
  const change = { valueOf() { data.amount = 7; return 1; } };
  console.log(data.amount, Number(change), data.amount);
}
main();
