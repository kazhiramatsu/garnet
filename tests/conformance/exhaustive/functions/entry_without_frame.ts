// An entry without a frame (docs/frameless_entry_design.md): a function that answers from a field or a
// flag before its first call is emitted as its leading part and the function in full, which starts
// again from the arguments when the leading part would call or store. Whatever the leading part did
// before it left must not be seen: every read below that can run code (a Proxy's trap, an accessor)
// is counted, and a parameter assigned before the leave is the argument again.
class Node {
  kind = 0;
  flags = 0;
  parent: Node | undefined = undefined;
  cache: string | undefined = undefined;
  n = 0;
}
class Sub extends Node {
  reads = 0;
  get extra(): number {
    this.reads++;
    return this.kind * 2;
  }
}
let calls = 0;
let tidied = 0;
function slow(n: Node, depth: number): string {
  calls++;
  return "s" + n.kind + ":" + depth;
}
// (the functions below end in this: a function of a few instructions is given no entry, the C compiler
// inlines it whole)
function tidy(n: Node, a: number, b: number): number {
  if (n.n > 1000) {
    n.n = 0;
    tidied++;
  }
  if (a > b) {
    const t = a;
    a = b;
    b = t;
  }
  if (b - a > 1000000) tidied += 2;
  if (n.flags > 64) {
    n.flags &= 63;
    tidied += 3;
  }
  return a + b;
}
// a field's answer, a flag's, or the call
function text(n: Node, depth: number): string {
  if (n.cache !== undefined) return n.cache;
  if ((n.flags & 1) !== 0) return "flag";
  const t = slow(n, depth);
  n.cache = t;
  if (tidy(n, depth, t.length) < 0) n.cache = undefined;
  if (n.n > 2000 && tidy(n, t.length, depth) < 0) n.cache = undefined;
  return t;
}
// a parameter assigned before the leave: the function in full starts from the argument
function scaled(n: Node, k: number): number {
  k = k | 0;
  if (n.kind === 7) return k;
  k = k * 2;
  if (n.flags === 3) return k + 1;
  calls++;
  if (tidy(n, k, 3) < -1000) k = 0;
  if (n.n > 2000 && tidy(n, 3, k) < -1000) k = 0;
  return k + n.n + bump(n);
}
function bump(n: Node): number {
  n.n++;
  return n.n;
}
// each kind of raw return
function isFlagged(n: Node | undefined): boolean {
  if (n === undefined) return false;
  if (n.flags & 2) return true;
  if (tidy(n, 1, 2) > 1000) return false;
  if (n.n > 2000 && tidy(n, 2, 1) > 1000) return false;
  return slow(n, 0).length > 4;
}
function ratio(n: Node): number {
  if (n.kind === 0) return 0.5;
  if (tidy(n, 1, 2) > 1000) return -1;
  if (n.n > 2000 && tidy(n, 2, 1) > 1000) return -1;
  return slow(n, 1).length / 4;
}
function count(n: Node): number {
  if (n.kind < 3) return n.kind + 1;
  if (tidy(n, 1, 2) > 1000) return -1;
  if (n.n > 2000 && tidy(n, 2, 1) > 1000) return -1;
  return slow(n, 2).length;
}
// the function in full calls the entry again
function depthOf(n: Node): number {
  if (n.parent === undefined) return 0;
  calls++;
  if (tidy(n, 1, 2) > 1000) return -1;
  if (n.n > 2000 && tidy(n, 2, 1) > 1000) return -1;
  return 1 + depthOf(n.parent);
}
// a receiver that is no instance: the guard's failing side leaves, and the function in full reads it once
function kindOf(n: Node): number {
  if (n.kind > 100) return -1;
  if (n.flags > 100) return -2;
  if (slow(n, 3).length > 1000) return -3;
  if (n.kind > 1000 && slow(n, 3).length > 2000) return -4;
  if (n.kind > 2000 && slow(n, 3).length > 3000) return -5;
  return slow(n, 3).length + n.kind;
}
// an accessor before the call: read once, by the function in full
function viaAccessor(s: Sub): number {
  if (s.flags === 9) return 9;
  if (s.extra > 6) return s.extra;
  if (tidy(s, 1, 2) > 1000) return -1;
  if (s.n > 2000 && tidy(s, 2, 1) > 1000) return -1;
  return slow(s, 4).length;
}
// a test nested in a test, and a path that returns nothing
function nested(n: Node, pick: number): string | undefined {
  if (n.kind > 2) {
    if (pick === 0) return "a";
    if (n.parent !== undefined) {
      if (n.parent.kind === 1) return "p1";
      return slow(n.parent, 5);
    }
  } else {
    if (pick === 1) return undefined;
  }
  if (n.flags === 0) return;
  return slow(n, 6);
}
// a chain of tests on one value: the emitter's `switch` in the function in full, its tests in the entry
function chain(n: Node): string {
  const k = n.kind;
  if (k === 0) return "zero";
  else if (k === 1) return "one";
  else if (k === 2) return "two";
  else if (k === 3) return "three";
  else if (k === 4) return "four";
  return slow(n, 7);
}

function main() {
  const nodes: Node[] = [];
  for (let i = 0; i < 24; i++) {
    const n = i % 5 === 4 ? new Sub() : new Node();
    n.kind = i % 9;
    n.flags = i % 4;
    if (i > 0) n.parent = nodes[(i * 7) % i];
    nodes.push(n);
  }
  const out: string[] = [];
  for (const n of nodes) {
    out.push(text(n, 1), text(n, 2));
    out.push(String(scaled(n, 3.7)), String(scaled(n, -2)));
    out.push(String(isFlagged(n)), String(ratio(n)), String(count(n)), String(depthOf(n)));
    out.push(String(nested(n, n.kind % 3)), chain(n));
  }
  out.push(String(isFlagged(undefined)));
  console.log(out.join(","));
  console.log(calls);

  // receivers that are no instances of the class
  const plain: any = { kind: 200, flags: 0 };
  const plain2: any = { kind: 5, flags: 200 };
  const plain3: any = { kind: 5, flags: 1 };
  console.log(kindOf(plain), kindOf(plain2), kindOf(plain3));
  let traps = 0;
  const seen: string[] = [];
  const proxy: any = new Proxy(
    { kind: 6, flags: 2 },
    {
      get(target: any, key: string | symbol) {
        traps++;
        seen.push(String(key));
        return target[key];
      },
    },
  );
  console.log(kindOf(proxy), traps, seen.join("|"));
  traps = 0;
  seen.length = 0;
  console.log(text(proxy, 9), traps, seen.join("|"));
  for (const bad of [undefined, null] as any[]) {
    try {
      console.log(kindOf(bad));
    } catch (e) {
      console.log((e as Error).constructor.name);
    }
    try {
      console.log(text(bad, 0));
    } catch (e) {
      console.log((e as Error).constructor.name);
    }
  }
  // an accessor is run once a call
  const s = new Sub();
  s.kind = 2;
  console.log(viaAccessor(s), s.reads);
  s.kind = 5;
  console.log(viaAccessor(s), s.reads);
  s.flags = 9;
  console.log(viaAccessor(s), s.reads);
  console.log(calls, tidied);
}
main();
