# Cursor-driven `for..of` over Map and Set

Implemented in Session 350 (build `x42`); exporter, emitter (five static
builtins) and runtime. Knob `TSAOT_FOROF_CURSOR=0` keeps the iterator
protocol (the parity oracle sets it on its exporter line).

## Finding

The per-key histogram of the dictionary lookups (`x41`, `prop_find`
11.6M calls per compile) put the iterator protocol near the top: `value`
1.05M, `done` 1.05M, `next` 0.70M, `__array_iterator_index` 0.70M. A
`for..of` over a Map or Set (or over `keys()` / `values()` / `entries()`
of one) was lowered to the protocol: `map.entries` builds an iterator
object holding its source, position and kind as named properties, every
step is a dynamic `next` method call that reads those three properties
through the dictionary, binary-searches the insertion-order ids,
allocates a result object, writes `value` and `done` into it and, for
entries, allocates the `[k, v]` pair; the loop then reads `done` and
`value` back through the dictionary. About a million steps per compile,
each with four dictionary lookups and two or three allocations.

## Change

The exporter lowers such a loop to a cursor over the collection itself:

    last = prev = -1
    loop while (idx = map.cursorNext(coll, last, prev)) >= 0:
      last = map.cursorOrder(coll, idx)
      prev = idx
      k = map.cursorKey(coll, idx); v = map.cursorVal(coll, idx)   # or cursorPair
      <bind the loop variable; body>

A cursor, an iterator and the console preview use the same insertion
ids. Each step finds the first live entry with an id greater than
`last`. Deleting and reinserting a key moves it to the end. An iterator
can see entries added after `clear()` until it has returned `done`.

Before the first move of an observed entry, the insertion id is the
first id plus the dense index. The first traversal sets the first id
to 1 on a mutable collection. A zero value means no reader has needed
stable ids. Clearing advances the first id by the old dense length,
including holes. A published collection needs no writes, even on first
use. Readers use 1 as the default first id there.

Deleting an entry can leave a hole without changing any other index.
Only a deletion that shifts entries, or a compaction, materializes ids
for an observed collection. From then on each append takes the next
explicit id. If the last id still occupies the previous slot the cursor
advances one slot. Otherwise it uses binary search. Both representations
skip holes before returning. The view is valid only until the next
mutation, so the loop holds just two numbers across the body.

A `[k, v]` pattern of two plain names binds the key and the value
directly (no pair array); any other pattern, a plain variable or an
assignment target receives the pair (`cursorPair`) and goes through the
usual destructuring. `keys()` binds the key, `values()` the value; on a
Set both are the element and `entries()` gives `[v, v]`. Per-iteration
capture cells are set up exactly as in the protocol-driven loop, and
`continue` is a plain jump (the step is in the loop condition). A
receiver that is not a Map or Set at run time (an `any` flow) throws a
TypeError, as the protocol's `map.entries` did. Map and Set iterators
have no observable `return`, so nothing closes on `break`.

`Map.prototype.forEach` and `Set.prototype.forEach` are the same walk
(`ts_map_foreach`, `ts_set_foreach`: `cursorNext` and `cursorOrder` around
the callback's call) since Session 373. Before, they walked by index over
the length at the start: an entry the callback added was never visited,
and in a small collection, whose delete closes the gap, the entry after a
deleted one was skipped (`m.forEach((v, k) => { if (old(v)) m.delete(k); })`
left every second old entry in the map; silent). Fixture
`maps_sets/foreach_mutation`.

Not covered: iterators consumed elsewhere (spread, `Array.from`,
`arrayFrom(iter)` in the compiler's `core.ts`, generators that take an
iterable) still go through the protocol.

## Copying and clearing a Map

`new Map(source)` can skip pair allocation when the destination setter,
the source iterator and the iterator's `next` are the built-ins. A fresh
young destination can copy dense buffers and lookup tables directly.
It owns each buffer and starts with fresh iterator state. For holes,
excess capacity or an older destination the runtime inserts live entries
individually. Custom hooks continue to use the iterator protocol.

A reused Map can have a large lookup table and only a few live keys.
With no tombstones and at most one entry per 16 slots, `clear()` zeros
the occupied slots. For linear probing the first slot of each occupied
run must be the home slot of its key, since the preceding slot is empty.
Walking from each home to the first zero therefore clears the entire
run, including a run that wraps around. Each nonzero slot is visited
once. A direct table only needs the live keys. Other tables use `memset`.

## Verification

The `lazy_iteration_order` and `copy_entries` fixtures cover concurrent
iterators, clear and refill, moving entries, inspection, independent
copies and a custom iterator. The runtime tests also check wraparound
collisions, reused direct tables and the point at which ids materialize.

Fixture `maps_sets/forof_cursor`: all six forms on both collections,
mutation during the loop (add, delete the current, delete a later one,
re-add, clear and refill), destructuring with defaults, holes, rest and
nesting, a plain variable and an assignment target receiving the pair,
nested loops over the same map with `break` and `continue`, closures
capturing the loop variables, large collections in the indexed mode
with deletions, number keys, and a non-collection receiver. Identical to
V8 with the cursor, with the knob off and under `TSAOT_GC_YOUNG_THRESHOLD=1`;
the existing Map/Set iterator and `for..of` fixtures unchanged.

## Results

Kernel `benchmarks/patterns/map_forof.ts` (a 2,000-entry Map walked as
entries, keys and values, and a 2,000-element Set, 400 rounds, with
insertions): 348 ms with the protocol, 161 ms with the cursor and the
binary search per step, 48 ms with the previous-index hint; Node 66-71 ms
(5.2x -> 0.73x). The compiler is neutral (`x42` against `x41`: 4.641 vs
4.611 s and 4.627 vs 4.632 s median): its Map iteration runs through the
`core.ts` iterator helpers typed `Iterable`, where the protocol stays.

On the `codex/tsrs-perf` branch, linking the same generated kernel
against the runtime before and after implicit ids (M5, 12 alternating
pairs after warm-up) reduced retired instructions from 709 to 456
million and cycles from 144 to 121 million by median. Both produced
the same output as Node. The kernel exercises the cursor paths heavily.
For the smaller effect on compiler projects, see the measurements
through `0018` in `benchmarks/tsc_ts_native/upstream/README.md`.
