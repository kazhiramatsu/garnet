// `using` and `await using` declarations in typed code: a block, an early return, a throw out of the body, a
// for..of head, a null resource, an async body. (Reject fixtures until the declarations landed; the untyped
// coverage, DisposableStack and SuppressedError included, is statements/using_declarations.)
// The library of the default target has no Symbol.dispose: the program declares what it uses, as a project
// without `lib: ["esnext.disposable"]` does.
export {};
declare global {
  interface SymbolConstructor {
    readonly dispose: unique symbol;
    readonly asyncDispose: unique symbol;
  }
  interface Disposable {
    [Symbol.dispose](): void;
  }
  interface AsyncDisposable {
    [Symbol.asyncDispose](): PromiseLike<void>;
  }
}

const log: string[] = [];
const flush = (): string => {
  const line = log.join(", ");
  log.length = 0;
  return line;
};

class Resource implements Disposable {
  constructor(readonly name: string) {}
  [Symbol.dispose](): void {
    log.push("dispose " + this.name);
  }
}

class AsyncResource implements AsyncDisposable {
  constructor(readonly name: string) {}
  async [Symbol.asyncDispose](): Promise<void> {
    log.push("async dispose " + this.name);
  }
}

{
  using first = new Resource("a"), second = new Resource("b");
  log.push("body " + first.name + second.name + " " + (first instanceof Resource));
}
console.log(flush());

function early(): string {
  using held = new Resource("early");
  return "returned " + held.name;
}
console.log(early(), flush());

function thrown(): void {
  using held = new Resource("thrown");
  throw new Error("from the body of " + held.name);
}
try {
  thrown();
} catch (e) {
  console.log((e as Error).message, flush());
}

for (using each of [new Resource("x"), new Resource("y")]) log.push("loop " + each.name);
console.log(flush());

{
  using absent: Resource | null = null;
  log.push("a null resource is skipped: " + (absent === null));
}
console.log(flush());

async function main(): Promise<void> {
  {
    await using resource = new AsyncResource("r"), plain = new Resource("p");
    log.push("async body " + (resource instanceof AsyncResource) + " " + plain.name);
  }
  console.log(flush());
}
main();
