// A module started as a worker of itself whose top-level interface names one of its classes: the module's top level
// becomes the body of the worker's entry, and the interface stayed outside it ("Cannot find name 'TreeNode'", on main
// before Session 374 as well). Its own types go into the body with the classes. (A message carries plain data: the
// tree is posted as plain objects, which the class's type admits structurally.) Session 374's review.
import { Worker, isMainThread, parentPort } from "node:worker_threads";
class TreeNode { constructor(public id: number, public kids: TreeNode[]) {} }
interface Graph { root: TreeNode; n: number }
type Sizer = (x: TreeNode) => number;
const size: Sizer = (x) => { let s = 1; for (const k of x.kids) s += size(k); return s; };
if (isMainThread) {
  const w = new Worker(new URL(import.meta.url));
  w.on("message", (g: Graph) => console.log("got", g.n, size(g.root), size(new TreeNode(9, [g.root]))));
} else {
  const g: Graph = { root: { id: 0, kids: [{ id: 1, kids: [] }, { id: 2, kids: [] }] }, n: 3 };
  parentPort!.postMessage(g);
}
