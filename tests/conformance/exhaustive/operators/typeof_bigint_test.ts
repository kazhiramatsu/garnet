// `typeof x === "bigint"` as a test (the fused form, docs/typeof_test_design.md): the literal was missing
// from the tests the emitter knows, and an unknown literal is the constant false.
function ty(x: unknown): string {
  if (typeof x === "bigint") return "big";
  return "def";
}
function ty2(x: unknown): string { return typeof x; }
function main(): void {
  console.log(ty(10n), ty(BigInt(5)), ty2(10n), typeof 10n, ty(1), ty("s"));
  const v: unknown = 10n;
  console.log(typeof v === "bigint", typeof v);
}
main();
