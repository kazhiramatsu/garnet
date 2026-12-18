// `x instanceof Base` for instances of a class declared in a function (a prototype per evaluation: the later
// evaluations' instances carry a relinked class word) and of two such classes. The class's interval alone
// answered false for every evaluation but the first (Session 373's review of the s373-perf branch).
class Base { k = 1; }
function mk(n: number): Base {
  class D extends Base { m(): number { return 2 + n * 0; } }
  return new D();
}
function mk2(n: number): Base {
  class E extends Base { e = 5; m(): number { return 3; } }
  return new E();
}
function main(): void {
  const a = mk(1);
  const b = mk(2);
  const c = mk2(1);
  const d = mk2(2);
  console.log(String(a instanceof Base), String(b instanceof Base), String(c instanceof Base), String(d instanceof Base));
}
main();

class Root { k = 1; }
function mkOnce(): Root { class A extends Root { z = 2; } return new A(); }
function mkEach(i: number): any { class A extends Root { z = i; } return new A(); }
function again(): void {
  const a = mkOnce(), b = mkOnce();
  const xs: any[] = [];
  for (let i = 0; i < 3; i++) xs.push(mkEach(i));
  console.log(a instanceof Root, b instanceof Root, xs.map((x) => x instanceof Root).join(","));
}
again();
