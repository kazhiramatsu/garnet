// An element past the end of an array is its prototype's, where the program put one there.
const t = (n: string, f: () => unknown): void => { try { console.log(n, f()); } catch (e) { console.log(n, (e as Error).name, (e as Error).message); } };
t("any past the end", () => { (Array.prototype as any)[3] = "p"; const a: any = [1, 2]; const r = a[3]; delete (Array.prototype as any)[3]; return r; });
t("any[] past the end", () => { (Array.prototype as any)[3] = "p"; const a: any[] = [1, 2]; const r = a[3]; delete (Array.prototype as any)[3]; return r; });
t("any[] hole", () => { (Array.prototype as any)[0] = "p"; const a: any[] = [, 2]; const r = a[0]; delete (Array.prototype as any)[0]; return r; });
t("number[] past", () => { (Array.prototype as any)[3] = 9; const a: number[] = [1, 2]; const k = [3][0]!; const r = a[k]; delete (Array.prototype as any)[3]; return r; });
t("string[] past", () => { (Array.prototype as any)[3] = "s"; const a: string[] = ["1", "2"]; const k = [3][0]!; const r = a[k]; delete (Array.prototype as any)[3]; return r; });
t("in", () => { (Array.prototype as any)[3] = "s"; const a: string[] = ["1", "2"]; const r = 3 in a; delete (Array.prototype as any)[3]; return r; });
t("Object.prototype", () => { (Object.prototype as any)[3] = "o"; const a: any = [1, 2]; const b: string[] = []; const r = [a[3], b[3], ({} as any)[3]].join(); delete (Object.prototype as any)[3]; return r; });
t("string past", () => { (String.prototype as any)[3] = "o"; const a: any = "ab"; const r = a[3]; delete (String.prototype as any)[3]; return r; });
(Array.prototype as any)[3] = "p"; const b: any[] = [1, 2]; console.log(b[3]); delete (Array.prototype as any)[3]; console.log(b[3]);
