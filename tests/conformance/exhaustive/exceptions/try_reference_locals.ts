// Values assigned inside protected blocks and pending return/throw values
// must survive a longjmp and allocations in a nested finally.
function updated(fail: boolean): string {
  let value = { text: "before" };
  let seen = "";
  try {
    value = { text: "first" };
    if (fail) throw "expected";
    value = { text: "second" };
  } catch {
    seen += value.text;
    value = { text: "caught" };
  } finally { seen += "/" + value.text; }
  return seen;
}
function pending(fail: boolean): { text: string } {
  try {
    if (fail) throw { text: "thrown" };
    return { text: "returned" };
  } finally {
    try { throw { text: "inner" }; }
    catch (e) { console.log((e as { text: string }).text); }
  }
}
console.log(updated(true), updated(false), pending(false).text);
try { pending(true); } catch (e) { console.log((e as { text: string }).text); }
