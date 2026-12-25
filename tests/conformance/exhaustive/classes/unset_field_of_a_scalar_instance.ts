// @oracle esnext
// A definite field of an instance replaced by scalars, read before anything stored it.
class Leaf { v = 1 }
class L { child!: Leaf }
try { console.log(new L().child.v); } catch (e) { console.log(e === undefined, (e as Error)?.constructor?.name); }
