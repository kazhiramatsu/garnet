// Closures made in a try block and in its catch block (Session 371): each keeps what it closed over. Stack cells first
// touched in the two bodies shared a stack slot under the C compiler's stack coloring (the longjmp is no edge of its
// CFG), so the try's closure ran the catch's; and a catch parameter that shadows a captured name is its own binding.
function closures(): string {
  let p: () => string = () => "none", q: () => string = () => "none";
  try { const t = "try"; p = () => t; throw 1; } catch { const c = "catch"; q = () => c; }
  return p() + "," + q();
}
function shadow(): string {
  let probeTry: () => string = () => "", probeParam: () => string = () => "";
  const x = "outside";
  try { probeTry = () => x; throw "inside"; } catch (x: any) { probeParam = () => x; }
  return [probeTry(), probeParam(), x].join(",");
}
function nested(n: number): string {
  const out: (() => number)[] = [];
  for (let i = 0; i < n; i++) {
    try { const v = i * 10; out.push(() => v); if (i % 2) throw i; } catch (e: any) { const w = e * 100; out.push(() => w); }
  }
  return out.map((f) => f()).join(",");
}
console.log(closures(), shadow(), nested(4));
