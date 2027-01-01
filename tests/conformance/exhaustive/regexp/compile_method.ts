// RegExp.prototype.compile (Annex B): the object takes the new pattern and its lastIndex goes back to 0.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
t("compile", () => { const r: any = /a/g; r.lastIndex = 3; const s = r.compile("b+", "i"); return [s === r, String(r), r.test("xBB"), r.lastIndex, r.flags].join(); });
t("compile re", () => { const r: any = /a/g; r.compile(/c/y); return [String(r), r.sticky].join(); }); t("compile flags with re", () => { const r: any = /a/; return r.compile(/c/, "g"); }); t("compile none", () => { const r: any = /a/; return String(r.compile()); });
t("compile bad", () => { const r: any = /a/; try { r.compile("("); } catch (e) { return (e as Error).name + String(r); } return "no"; }); t("compile on object", () => (RegExp.prototype as any).compile.call({}));
t("names", () => Object.getOwnPropertyNames(RegExp.prototype).sort().join());
export {};
