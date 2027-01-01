// A method called on a number or a text that is missing says which method could not be read.
const m = new Map<string, number>(); const t = new Map<string, string>();
function run(f: () => unknown): void { try { console.log(f()); } catch (e) { console.log((e as Error).message); } }
run(() => m.get("a")!.toFixed(1)); run(() => m.get("a")!.toString()); run(() => m.get("a")!.toString(2)); run(() => m.get("a")!.toPrecision(3)); run(() => m.get("a")!.toExponential(3)); run(() => m.get("a")!.valueOf()); run(() => m.get("a")!.toLocaleString());
run(() => t.get("a")!.trim()); run(() => t.get("a")!.charCodeAt(0)); run(() => t.get("a")!.charAt(0)); run(() => t.get("a")!.split(",")); run(() => t.get("a")!.slice(1)); run(() => t.get("a")!.toUpperCase()); run(() => t.get("a")!.concat("x")); run(() => t.get("a")!.concat()); run(() => t.get("a")!.toString()); run(() => t.get("a")!.valueOf()); run(() => t.get("a")!.length); run(() => t.get("a")![0]); run(() => t.get("a")!.replace("a", "b")); run(() => t.get("a")!.padStart(3)); run(() => t.get("a")!.codePointAt(0)); run(() => t.get("a")!.localeCompare("b")); run(() => t.get("a")!.normalize()); run(() => t.get("a")!.match(/a/));
export {};
