// An element of an array literal by an index that a branch or a loop has changed.
function flag(): boolean { return Date.now() > 0; }
function text(x: unknown): string { return `${typeof x} ${String(x)}`; }
function a(): string { const t = new Uint8Array(2); let v: number = 1; if (flag()) v = t[5]; return text([1, 2][v]); }
function b(): string { let v: number = 1; if (flag()) v = 0; return text([1, 2][v]); }
function c(v: number): string { return text([1, 2][v]); }
function d(): string { const t = [5, 6]; let v: number = 1; if (flag()) v = t[7]; return text([1, 2][v]); }
function e(): string { let v: number = 1; if (flag()) v = NaN; return text([1, 2][v]); }
function g(): string { let v: number = 1; if (flag()) v = 0.5; return text([1, 2][v]); }
function h(): string { let v: number = 1; if (flag()) v = -1; return text([1, 2][v]); }
function i(): string { let v: number = 1; if (flag()) v = 9; const t = [1, 2]; t[v] = 4; return text(t.length); }
function j(): string { let v: number = 1; if (flag()) v = 0.5; const t = [1, 2]; t[v] = 4; return text(t[v]); }
for (const f of [a, b, () => c(0), () => c(undefined as any), d, e, g, h, i, j]) { try { console.log(f()); } catch (e) { console.log(String(e)); } }
export {};
