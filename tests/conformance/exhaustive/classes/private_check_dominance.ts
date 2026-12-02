// @oracle esnext
class Base {
  constructor(receiver: any) { return receiver; }
}
class Stamp extends Base {
  #a = 2;
  #b = Stamp.duringInit(this);

  static duringInit(o: any): number {
    const first = o.#a;
    try { return first + o.#a + o.#b; }
    catch (e) { console.log(first, (e as Error).name); }
    return 5;
  }
  static read(o: any, branch: boolean): number {
    let sum = 0;
    if (branch) sum += o.#a;
    else sum -= o.#a;
    return sum + o.#a + o.#b;
  }
  static loop(o: any, replacement: any): number {
    let sum = o.#a;
    for (let i = 0; i < 2; i++) {
      sum += o.#a;
      o = replacement;
    }
    return sum;
  }
  static caught(o: any): number {
    const a = o.#a;
    try { o = Object.setPrototypeOf({}, null); throw o; }
    catch (o) { return a + (o as any).#a; }
  }
}
function main(): void {
  const object = {};
  new Stamp(object);
  console.log(Stamp.read(object, true), Stamp.read(object, false));
  console.log(Stamp.loop(object, object));
  try { Stamp.loop(object, {}); } catch (e) { console.log((e as Error).name); }
  try { Stamp.caught(object); } catch (e) { console.log((e as Error).name); }
}
main();
