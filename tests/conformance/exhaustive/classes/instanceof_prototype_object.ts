// `p instanceof A` where p is a class's prototype object (the subclass test `Sub.prototype instanceof Base`):
// no instance, so its class word is outside every interval, and behind A's prototype all the same. The
// interval alone answered false (V8: true for B.prototype against A).
class A { x = 1; }
class B extends A { y = 2; }
function check(p: unknown): string {
  return String(p instanceof A) + "," + String(p instanceof B);
}
function main(): void {
  const b = new B();
  const p = Object.getPrototypeOf(b);
  console.log(check(p), check(b), check(new A()), check({}));
  const q = Object.getPrototypeOf(p);
  console.log(check(q));
}
main();
