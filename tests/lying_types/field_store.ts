class A { x: number = 1; } function main(){ const a = new A(); const xs: number[] = [1]; a.x = xs[3]; console.log(a.x, typeof a.x); } main();
