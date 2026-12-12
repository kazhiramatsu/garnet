// V6: no cast, no unsound variance: a function returning a B is a function returning an A (B has all of A's
// members); its result, typed A, is a B whose `items` is not assigned yet
class A { items: number[] = [1, 2]; }
class B { items!: number[]; extra: number = 7; }
const mk: () => A = (): B => new B();
function run(): string {
  try { return String(mk().items[0]); } catch (e) { return e instanceof TypeError ? "TypeError" : "Error"; }
}
console.log(new A().items.length, run());
