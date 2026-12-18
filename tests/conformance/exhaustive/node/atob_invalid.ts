// atob checks its input as Node does (the forgiving-base64 decode): a character outside the alphabet, an `=` before
// the end or a third one, and a length of one past a multiple of four are an InvalidCharacterError; ASCII whitespace
// is skipped. The decode was lenient and answered garbage (on main before Session 374 as well). Session 374's review.
const inputs = ["abc!", "café", "a", "ab=c", "YQ", " YW Jj ", "YWJj====", "YWJj", "YWI=", "YQ==", "YQ=", "Y Q = =", "", "\tYW\nJj\r", "-_-_"];
for (const s of inputs) {
  try { console.log(JSON.stringify(s), JSON.stringify(atob(s))); }
  catch (e) { console.log(JSON.stringify(s), (e as Error).name, (e as Error).constructor.name); }
}
