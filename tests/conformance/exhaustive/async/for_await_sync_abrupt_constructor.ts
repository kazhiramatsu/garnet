// C3: AsyncFromSyncIteratorContinuation + PromiseResolve(%Promise%, value)
// must read value.constructor on native Promises and reject on abrupt completion.

async function testForAwait() {
  const actual: string[] = [];
  async function f() {
    const p = Promise.resolve(0);
    Object.defineProperty(p, "constructor", {
      get() {
        throw new Error("boom");
      },
    });
    actual.push("start");
    for await (const x of [p]) {
      actual.push("body:" + x);
    }
    actual.push("never");
  }

  const pTick = Promise.resolve(0)
    .then(() => actual.push("tick 1"))
    .then(() => actual.push("tick 2"));

  const pCatch = f().catch((e: any) => actual.push("catch:" + e.message));

  await Promise.all([pTick, pCatch]);
  console.log("for-await:", actual.join(","));
}

async function testPromiseResolve() {
  const p = Promise.resolve(1);
  Object.defineProperty(p, "constructor", {
    get() {
      throw new Error("ctor-err");
    },
  });
  try {
    Promise.resolve(p);
    console.log("resolve-throw:no");
  } catch (e: any) {
    console.log("resolve-throw:" + e.message);
  }

  const p2 = Promise.resolve(42);
  Object.defineProperty(p2, "constructor", { value: function () {} });
  const r2 = Promise.resolve(p2);
  console.log("resolve-diff-ctor:", r2 === p2, await r2);
}

testForAwait().then(() => testPromiseResolve());
