// The numbers of a JSON text, bit by bit: of every length and exponent, and the exact decimals between two doubles.
let seed = 11;
const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed >>> 4) / 268435456 * n); };
const f = new Float64Array(1), u = new Uint32Array(f.buffer);
const digits = (n: number): string => { let s = String(1 + rnd(9)); for (let i = 1; i < n; i++) s += rnd(10); return s; };
const bits = (): number => { u[0] = (rnd(65536) * 65536 + rnd(65536)) >>> 0; u[1] = (rnd(2048) * 1048576 + rnd(1048576)) >>> 0; return Number.isFinite(f[0]) ? f[0] : 1; };
/* the exact decimal text of m * 2^e */
const exact = (m: bigint, e: number): string => { if (e >= 0) return (m << BigInt(e)).toString(); const s = (m * 5n ** BigInt(-e)).toString().padStart(-e + 1, "0"); return s.slice(0, s.length + e) + "." + s.slice(s.length + e); };
const make = (k: number): string => {
  switch (k % 12) {
    case 0: return digits(1 + rnd(19)); case 1: return digits(1 + rnd(17)) + "e" + (rnd(60) - 30); case 2: return digits(1 + rnd(25)) + "e" + (rnd(660) - 345);
    case 3: return rnd(10) + "." + digits(1 + rnd(20)); case 4: return String(bits()); case 5: return digits(1 + rnd(8)) + "." + digits(1 + rnd(8));
    case 6: { const m = (BigInt(rnd(1 << 26)) * 134217728n + BigInt(rnd(134217728))) * 2n + 1n + 18014398509481984n; return exact(m, rnd(14) - 1); }         /* between two doubles */
    case 7: { const m = (BigInt(rnd(1 << 26)) * 134217728n + BigInt(rnd(134217728))) * 2n + 1n + 18014398509481984n; const t = exact(m, -1 - rnd(12)); return rnd(2) ? t : t.slice(0, 19); }
    case 8: return bits().toPrecision(17); case 9: return bits().toPrecision(16); case 10: return "0.000" + digits(1 + rnd(18)); default: return (bits() / 3).toExponential(18);
  }
};
let h = 2166136261, n = 0;
for (let b = 0; b < 40; b++) {
  const parts: string[] = []; for (let i = 0; i < 5000; i++) { const t = make(i); parts.push((rnd(2) ? "-" : "") + t.replace(/^-/, "").replace(/^0+(?=\d)/, "")); }
  const t = "[" + parts.join(b % 2 ? "," : " , ") + "]"; const v: number[] = JSON.parse(b % 3 ? t : t.slice(0, -1) + ',"日"]');
  for (let i = 0; i < 5000; i++) { f[0] = v[i]; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ u[1], 16777619) >>> 0; if (v[i] !== Number(parts[i])) { n++; if (n < 5) console.log("differs from Number", parts[i], v[i], Number(parts[i])); } }
  console.log(b, h);
}
console.log(n);
export {};
