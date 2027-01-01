// An object's number property, a tuple's element and a variable that an `any` gave a string.
class C { n: number = 1; m = 2; constructor(public k: number) {} sum(): number { return this.n + this.m + this.k; } show(): string { return typeof this.n + this.n; } }
interface Point { x: number; y: number }
function norm(p: Point): number { return p.x + p.y; }
function main() {
  const c = new C(3); (c as any).n = "7"; console.log(c.sum(), c.show(), c.n + 1, c.n * 2);
  const o: Point = Object.assign({ x: 1, y: 2 }, { y: "5" } as any); console.log(norm(o), o.y + 1);
  const { x, y } = { x: "a", y: 2 } as any as Point; console.log(x + y);
  let g: number = "3" as any; g += 1; console.log(g); g++; console.log(g, typeof g);
  const t: [number, string] = ["1", "b"] as any; console.log(t[0] + 1); const [u] = t; console.log(u + 1);
}
main();
