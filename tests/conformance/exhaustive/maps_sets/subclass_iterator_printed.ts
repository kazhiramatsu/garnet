// console.log shows what the iterator of a Map or Set gives, as Node does, up to the `size` the object answers.
class Big extends Set<number> { override get size(): number { return 150; } override *[Symbol.iterator](): SetIterator<number> { for (let i = 0; i < 120; i++) yield i; } }
console.log(new Big([1]));
class Two extends Map<string, number> { override *[Symbol.iterator](): MapIterator<[string, number]> { try { yield ["a", 1]; yield ["b", 2]; yield ["c", 3]; } finally { console.log("closed"); } } }
console.log(new Two([["z", 0], ["w", 1]]));
console.log(new Two());
console.log({ deep: { m: new Two([["z", 0]]) } });
class Named extends Map<string, number> { name = "n"; }
console.log(new Named([["a", 1]]), [new Set([1]), new Map([[1, new Set(["x"])]])]);
