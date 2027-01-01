// an `any` gives a place typed string a number, an array, an object, null: a string's method is then the value's own method by
// the name, or the TypeError that it has none
const w: any = JSON.parse('{"n":3,"a":[1,2],"z":null,"o":{"length":"7"},"t":true}');
function t(k: string, f: () => unknown): void { try { console.log(k, f()); } catch (e) { console.log(k, e instanceof TypeError); } }
for (const k of ["n", "a", "z", "o", "t", "u"]) {
  const s: string = w[k];
  t(k + " [0]", () => s[0]); t(k + " charAt", () => s.charAt(0)); t(k + " cca", () => s.charCodeAt(0)); t(k + " slice", () => s.slice(1)); t(k + " upper", () => s.toUpperCase()); t(k + " +", () => s + "x"); t(k + " tpl", () => `${s}`.length > 0); t(k + " eq", () => s === "3"); t(k + " lt", () => s < "5"); t(k + " if", () => s ? 1 : 2); t(k + " indexOf", () => s.indexOf("1")); t(k + " split", () => s.split(",").length); t(k + " inc", () => s.includes("1")); t(k + " trim", () => s.trim());
  t(k + " switch", () => { switch (s) { case "a" as string: return 1; default: return 2; } }); t(k + " sub", () => s.substring(0, 1)); t(k + " sw", () => s.startsWith("1")); t(k + " concat", () => s.concat("x")); t(k + " rep", () => s.replace("1", "2")); t(k + " ne", () => s !== ""); t(k + " +=", () => { let r = "a"; r += s; return r.length > 0; }); t(k + " at", () => (s as any).at(0)); t(k + " pad", () => s.padStart(3)); t(k + " cp", () => s.codePointAt(0));
}
function q(f: () => unknown): void { t("", f); }
const w1: string = new String("abc") as any; 
q(() => w1.slice(1)); q(() => w1.toUpperCase()); q(() => w1.indexOf("c")); q(() => w1.split("").length); q(() => w1.charAt(1)); q(() => w1.trim()); q(() => w1.includes("b")); q(() => w1.startsWith("a")); q(() => w1.padStart(5)); q(() => w1.repeat(2)); q(() => w1.concat("d")); q(() => w1.replace("a", "z")); q(() => w1[1]); q(() => w1.charCodeAt(0)); q(() => w1.localeCompare("abc")); q(() => w1.trimEnd()); q(() => w1.substring(1)); q(() => w1.endsWith("c")); q(() => w1.lastIndexOf("b")); q(() => w1.replace(/b/, "-")); q(() => w1.match(/b/)?.index); q(() => w1.search(/c/)); q(() => w1.split(/b/).length); q(() => /b/.test(w1)); q(() => w1 + "x"); q(() => `${w1}y`);
class T extends String { slice(): string { return "own"; } } const u: string = new T("xyz") as any; q(() => u.slice(1)); q(() => u.charAt(0));
const n: string = 12 as any; q(() => n.replace(/1/, "-")); q(() => n.match(/2/)?.index); q(() => n.search(/2/)); q(() => n.split(/2/).length); q(() => /2/.test(n)); q(() => n.match("1")); q(() => [..."ab" + n].length); q(() => [...n].length); q(() => n.normalize()); q(() => n.toLocaleUpperCase()); q(() => [...n.matchAll(/1/g)].length);
export {};
