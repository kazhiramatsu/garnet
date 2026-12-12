// V5: no cast, no unsound variance: a function taking an A is a function taking a B (B has all of A's members),
// so its parameter typed A receives a B, whose `items` is not assigned yet
class A { items: number[] = [1, 2]; }
class B { items!: number[]; extra: number = 7; }
const g: (x: B) => string = (a: A): string => {
  let s = "";
  for (let i = 0; i < 1; i++) s += String(a.items[i]);
  return s;
};
function run(b: B): string {
  try { return g(b); } catch (e) { return e instanceof TypeError ? "TypeError" : "Error"; }
}
const full = new B();
full.items = [5];
console.log(new A().items.length, run(full), run(new B()));
