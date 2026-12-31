function main(){ const xs: string[] = ["a"]; const s = xs[4]; console.log(s, typeof s); try { console.log(s.length); } catch (e) { console.log(String(e)); } } main();
