// A callback of replace that uses the same regular expression (test, lastIndex, a nested replace) changes neither what is
// matched next nor the captures: the matches are found before the first call.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
t("test inside", () => { const re = /a/g; return "aaa".replace(re, () => String(re.test("xxxxa")) + re.lastIndex); });
t("lastIndex inside", () => { const re = /a/g; let n = 0; return "aaaa".replace(re, () => { re.lastIndex = 100; return String(++n); }) + re.lastIndex; });
t("back inside", () => { const re = /a/g; let n = 0; return "aaaa".replace(re, () => { if (n < 20) re.lastIndex = 0; return String(++n); }) + n; });
t("nested", () => { const re = /(\w)(\d)?/g; const f = (s: string, d: number): string => s.replace(re, (m, a: string) => d > 0 ? "<" + f(a + d, d - 1) + ">" : m); return f("ab", 2); });
t("lastIndex in callback", () => { const re = /a/g; const seen: number[] = []; "aXa".replace(re, () => { seen.push(re.lastIndex); return ""; }); return seen.join(); });
t("replaceAll", () => { const re = /a/g; return "aba".replaceAll(re, (m, i: number) => { re.lastIndex = 0; return m + i; }); });
t("sticky", () => { const re = /a/gy; return "aaba".replace(re, () => { re.lastIndex = 3; return "-"; }) + re.lastIndex; });
t("empty", () => { const re = /x*/g; return "abc".replace(re, () => { re.lastIndex = 9; return "-"; }); });
t("one", () => { const re = /a/; return "aa".replace(re, () => { re.lastIndex = 5; return "b"; }) + re.lastIndex; });
t("throws", () => { const re = /a/g; try { "aaa".replace(re, () => { throw new Error("x" + re.lastIndex); }); } catch (e) { return (e as Error).message + re.lastIndex; } return ""; });
t("literal", () => "a1b2".replace(/[a-z](\d)/g, (_m, d: string) => "a9".replace(/\d/g, d)));
export {};
