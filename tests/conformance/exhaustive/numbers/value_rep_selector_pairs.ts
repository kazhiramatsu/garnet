function inspect(value: any): void {
  console.log(typeof value, value == null, value ?? "missing",
    typeof value === "string" ? value.length : 0, Number.isNaN(value));
}
function main(): void {
  for (const value of [undefined, null, false, true, 0, -1.25, NaN, "", "short", "a heap string"]) {
    inspect(value);
  }
  const object = {};
  const fn = () => 42;
  Object.setPrototypeOf(object, fn);
  console.log(Object.getPrototypeOf(object) === fn, fn(), Object.is(-0, 0));
}
main();
