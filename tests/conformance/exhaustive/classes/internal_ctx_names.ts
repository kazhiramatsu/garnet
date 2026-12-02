// These names are also used for compiler-created environments.
class __ctx_foo { x = 1; }
class __cell { __value = 2; }

function foo() {
  let count = 0;
  return () => ++count;
}

function main() {
  const counter = foo();
  const record = new __ctx_foo();
  const cell = new __cell();
  const read = (r: __ctx_foo, c: __cell) => [r.x, c.__value];
  console.log(read(new Proxy(record, { get: () => 7 }), new Proxy(cell, { get: () => 8 })).join(","));
  Object.freeze(record);
  Object.freeze(cell);
  try { record.x = 3; } catch (e) { console.log(e instanceof TypeError); }
  try { cell.__value = 4; } catch (e) { console.log(e instanceof TypeError); }
  console.log(read(record, cell).join(","), counter(), counter());
}
main();
