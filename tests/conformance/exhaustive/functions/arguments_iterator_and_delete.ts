// F1: arguments[Symbol.iterator] is Array.prototype[Symbol.iterator] (own, non-enumerable,
// writable, configurable) and `delete arguments.length` materializes and deletes the own property.
function checkDeleteLength(): string {
  const before = arguments.length;
  const ok = delete (arguments as any).length;
  const after = (arguments as any).length;
  return `${before}:${ok}:${after}`;
}

function checkOnlyDelete(): boolean {
  return delete (arguments as any).length;
}

function checkIterator(): string {
  const desc = Object.getOwnPropertyDescriptor(arguments, Symbol.iterator);
  const same = desc?.value === ([][Symbol.iterator]);
  const attrs = desc ? `${desc.writable}:${desc.enumerable}:${desc.configurable}` : "none";
  const vals = [...arguments];
  return `${same}:${attrs}:${vals.join(",")}`;
}

console.log((checkDeleteLength as any)(10, 20));
console.log((checkOnlyDelete as any)(1, 2, 3));
console.log((checkIterator as any)("a", "b"));
export {};
