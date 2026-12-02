// The callback retains three young objects across collections. A closure
// with a dynamic own property also retains a reference outside its capture array.
function churn(n: number): number {
  const xs: { n: number }[] = [];
  for (let i = 0; i < n; i++) xs.push({ n: i });
  return xs[n - 1].n;
}
function captured(xs: number[]): string {
  const a = { n: xs[0] }, b = { n: xs[1] }, c = { n: xs[2] };
  return xs.map(i => a.n + b.n + c.n + churn(40 + i)).join(",");
}
function decorated(n: number): number {
  const fn = () => n;
  const alias = fn as typeof fn & { payload: { n: number } };
  alias.payload = { n: n + 37 };
  const x = churn(100);
  return alias.payload.n + x + fn();
}
class Box { constructor(public child: { n: number }) {} }
function instance(n: number): number {
  const b = new Box({ n });
  (b as any).extra = { n: n + 3 };
  const x = churn(60);
  return b.child.n + (b as any).extra.n + x;
}
console.log(captured([2, 3, 4]), decorated(7), instance(9));
