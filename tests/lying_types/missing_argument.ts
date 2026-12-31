function f(n: number): string { return String(n) + typeof n; } function main(){ const g = f as any; console.log(g()); } main();
