function f(n: number): void { console.log(n, typeof n, n === undefined); } function main(){ const xs: number[] = [1]; f(xs[3]); f(xs[0]); } main();
