// yield* over a Map and a Set sees what is added and deleted on the way (it walked a copy, silently), and a throw
// into a yield* over an array, a string, a Map or a Set is the TypeError of an iterator without `throw` (the value
// thrown came through).

{
  const m = new Map([["a", 1], ["b", 2]]); const s = new Set([1, 2]); function* gm() { yield* m; } function* gs() { yield* s; } const arr = [1, 2];
  function* ga() { yield* arr; } for (const [k] of gm()) { if (k === "a") { m.set("c", 3); m.delete("b"); } console.log(k); } for (const x of gs()) { if (x === 1) { s.add(3); s.delete(2); } console.log(x); } for (const x of ga()) { if (x === 1) arr.push(9); console.log(x); } const t = (g: Iterator<unknown>) => { g.next(); try { console.log(g.throw!("boom")); } catch (e) { console.log(String(e)); } console.log(g.next()); };
  t(gm()); t(gs()); t(ga()); function* str() { try { yield* "ab"; } finally { console.log("F"); } } t(str());
  function* mk() { yield* m.keys(); yield* m.entries(); yield* s.values(); yield* arr.entries(); } console.log([...mk()]);
  t(mk()); console.log((gs() as any).return(5)); (async () => { async function* ag() { yield* arr; yield* s; yield* [Promise.resolve(4)]; } for await (const x of ag()) console.log(x); const i = ag(); await i.next(); try { await i.throw("z"); } catch (e) { console.log(String(e)); } })();
}

{
  function* g(): Generator<number, string, number> { try { const a = yield 1; console.log("got", a); yield* [2, 3]; return "r"; } catch (e) { console.log("caught", String(e)); yield 9; return "c"; } finally { console.log("fin"); yield 10; } } const i = g();
  console.log(i.next(), i.next(5), i.throw("boom"), i.return("x"), i.next(), i.next()); const [p, ...q] = g() as Iterable<number>;
  console.log(p, q); for (const x of g() as Iterable<number>) { if (x === 2) break; } const it = { *[Symbol.iterator]() { let n = 0; try { while (true) yield n++; } finally { console.log("closed", n); } } };
  const [x, , y] = it; console.log(x, y); outer: for (const a of it) { for (const b of it) { if (b > a) continue outer; if (a > 1) break outer; } } console.log(Math.max(...[1, 2, 3].values()), Array.from(it[Symbol.iterator]().take(3)), new Map(Object.entries({ a: 1 })).entries().toArray());
}
