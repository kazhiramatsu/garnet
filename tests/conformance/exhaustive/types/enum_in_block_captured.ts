// An enum declared in a block (of the module's top level, of a function, of a loop) and read by a closure that runs
// after the block: the enum was not captured and the closure read undefined (a TypeError at `K[2]`; on main before
// Session 374 as well). The worker entries put a root module's whole body in such a block.
const flag = (globalThis as any).__nope === undefined;
let later: () => string = () => "unset";
if (flag) {
  enum Kind { Small = 1, Big = 2 }
  class Job { constructor(public id: number) {} }
  const jobs = [new Job(1)];
  console.log("in block", Kind[2], Kind.Big, jobs.length);
  later = () => "later " + Kind[2] + " " + Kind.Small + " " + jobs[0].id;
}
console.log(later());
function inFunction(): () => string {
  enum K { A = 1, B = 2 }
  const g = () => K[2] + K.A;
  if (K.A === 1) { enum L { X = 5 } return () => g() + " " + L[5] + L.X; }
  return g;
}
console.log(inFunction()());
for (let i = 0; i < 2; i++) {
  enum M { P = 7 }
  setTimeout(() => console.log("loop", i, M[7], M.P), 0);
}
