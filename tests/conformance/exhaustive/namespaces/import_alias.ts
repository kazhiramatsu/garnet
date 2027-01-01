// `import A = N.X` of a namespace's member is another name of it
namespace Legacy {
  export const value = 1;
  export let count = 0;
  export class Point { constructor(public x: number) {} twice(): number { return this.x * 2; } }
  export namespace Inner { export function f(): string { return "f" + count; } }
  export enum Color { Red, Blue = 5 }
}
import Alias = Legacy;
import Point = Legacy.Point;
import Inner = Alias.Inner;
import Color = Legacy.Color;
console.log(Alias.value, new Point(4).twice(), Inner.f(), Color.Blue, Color[0]);
Alias.count++;
console.log(Legacy.count, Inner.f(), new Alias.Point(1) instanceof Point);
const p: Point = new Legacy.Point(7);
console.log(p.twice());
