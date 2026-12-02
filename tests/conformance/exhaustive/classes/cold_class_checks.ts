// Keep the argument and two numeric values live across the class and brand
// checks. Relinking an instance forces the prototype walk and brand lookup.
class Sample {
  #value = 7;
  read(other: any): number { return other.#value; }
}
class Derived extends Sample {}
function inspect(reader: Sample, other: any, a: number, b: number): void {
  const member = other instanceof Sample;
  try { console.log(member, a + reader.read(other) + b, other.tag); }
  catch (e) { console.log(member, e instanceof TypeError, a - b, other.tag); }
}
function main(): void {
  const reader = new Sample();
  const moved = new Derived();
  const proto = { tag: "moved" };
  Object.setPrototypeOf(moved, proto);
  inspect(reader, new Derived(), 10, 2);
  inspect(reader, moved, 20, 3);
  inspect(reader, Object.create(Sample.prototype), 30, 4);
}
main();
