function main(){ const m = new Map<string, number>([["a", 1]]); const v = m.get("b")!; console.log(v, typeof v, v === undefined); } main();
