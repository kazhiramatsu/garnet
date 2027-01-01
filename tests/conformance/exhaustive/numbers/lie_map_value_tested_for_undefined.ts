// A value of a Map<string, number> that is no number, behind a test for undefined: passed on, returned, in a text.
const map = new Map<string, number>([["a", 8], ["c", 9]]);
function half(a: number, b: number): number { return a > 0 ? a : b; }
function asked(k: string, d: number): number { const v = map.get(k); if (v !== undefined) return half(v, d); let w = map.get(k) ?? d; w = half(d, w); return w; }
function lie(x: any): any { return x; }
console.log(asked("a", -1), asked("zz", -1), asked("zz", 2));
(map as any).set("a", lie("5")); console.log(asked("a", -0.5));
(map as any).set("a", lie(true)); console.log(asked("a", -0.5), asked("a", NaN));
(map as any).set("a", lie(null)); console.log(asked("a", -0.5), asked("a", NaN));
{
const map = new Map<string, number>([["a", 8], ["c", 9]]);
function half(a: number, b: number): number { return a > 0 ? a : b; }
function asked(k: string, d: number): number { const v = map.get(k); if (v !== undefined) return half(v, d); return 7; }
function asked2(k: string, d: number): number { const v = map.get(k); return half(v!, d); }
function asked3(k: string, d: number): number { const v = map.get(k); if (v === undefined) return 0; return v; }
function asked4(k: string): string { const v = map.get(k); if (v === undefined) return "no"; return `${v} ${v + 1}`; }
(map as any).set("a", "5"); console.log(asked("a", -0.5), asked2("a", -0.5), asked3("a", -0.5), asked4("a"));
}
export {};
