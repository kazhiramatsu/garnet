function main(){ const xs: number[] = [1]; const ys: (number | string)[] = xs; ys.push("z"); const v = xs[1]; console.log(v, typeof v, v + 1); } main();
