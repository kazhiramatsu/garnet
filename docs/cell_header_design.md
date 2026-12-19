# The cell header at 8 bytes (H1), and sized instances without dynamic-property fields (H2)

Session 352. Status: design for H1, revised after a review (Codex,
gpt-6.1-sol at xhigh effort: one blocking, three major and one minor
finding), a second (two blocking, two major) and a third (one blocking,
one major, nothing minor), all answered below; H1 built in two commits
("H1 as built", below); H2 sketched. Runtime (`ts_rt.c`, `ts_rt.h`),
emitter (`emit_c.rs`), the frozen emitter's templates
(`analyzer_ts/src/emit.ts`, `emitc.ts`: the minimal fix the frozen-source
rule allows, as for D3). Follows `docs/gc_v2_design.md` §4.4 and §6.8.2
(D3: 32 bytes to 16). Comes before the threads work
(`docs/threads_design.md`): milestone A holds one program per checker, so
what a cell saves is saved once per checker.

## Why

Every live old cell at the end of a run, in its size class (statistics
build with a measurement walk that computes each cell's class bytes now
and with 8 fewer requested bytes, Session 352; payloads not included):

| | cells | bytes now | 8-byte header (H1) | H1 and H2 (24 bytes) |
|---|---|---|---|---|
| tsc-ts | 3.85 M | 503 MB | -35.4 MB (-7.0%) | -94.1 MB (-18.7%) |
| the TypeScript compiler | 4.03 M | 579 MB | -30.9 MB (-5.3%) | -31.0 MB |

A cell's saving is `capacity(request) - capacity(request - 8)`: within the
16-byte classes (up to 256 bytes) a request of 8 modulo 16 drops a class and
one of 0 modulo 16 does not (arrays at 112 bytes and Maps at 128 keep
theirs; objects and class instances with an even number of 8-byte fields,
functions, Sets, typed arrays shrink; strings shrink when their residue is
1 to 8); above 256 bytes the classes widen by about an eighth, so a few
cells save more and most nothing. Exit-live cell bytes are not peak RSS:
the A/B measures peak memory. tsc-ts's peak is 812 MB, so about 4% for
H1 and 12% with H2; H2 matters for programs built of class instances
(2.82 M of tsc-ts's 2.82 M live objects are sized instances; the
compiler's long-lived objects are plain objects made by constructor
functions). Time: 32 more header bytes per object cost tsc-ts 0.9%
(Session 351), so expect a few tenths of a percent from H1.

## H1: the header

```c
typedef struct ts_gc_header {
  uint8_t kind, mark, gen;
  uint8_t flags;            /* TS_HDR_REMEMBERED (bit 0), TS_HDR_SIZED (bit 1) */
  union {
    uint32_t pin_word;
    struct { uint16_t spare; uint8_t inline_cap; uint8_t hdr_spare; };
  };
} ts_gc_header;             /* 8 bytes, asserted */
```

`spare` keeps the allocation site id (`docs/site_pretenuring_design.md`).
The `remembered` byte becomes `flags`: bit 0 keeps its meaning (every
enrollment, reset, promotion and sweep masks it and leaves bit 1 alone),
bit 1 marks a sized class instance. Cells stay 16-byte aligned and a body
starts at offset 8, which every member allows (pointers, doubles, `tsv`,
coroutines' `jmp_buf`s; the review checked the layouts with Clang); the
bitmap and run arithmetic works on cell starts and size classes, not on
the header's length.

**A sized instance's extent.** Its struct size, in words after the
`ts_object` header, lives in `inline_cap` (low byte) and `hdr_spare` (high
byte): up to 65,535 words (module records are the largest classes: 1,399
fields in tsc-ts, 2,428 in the compiler, more than one byte holds). A plain
object keeps using `inline_cap` for its in-object slots and `hdr_spare` for
its remembered card range; `TS_HDR_SIZED` says which reading applies.
`delete`'s conversion of an instance into a plain object
(`obj_abandon_layout`) already reads the struct area as in-object slots: it
clears the flag and keeps the words as `inline_cap` (it refuses areas above
255 slots today, so the high byte is then 0), after which its card write is
a plain object's.

**Nothing else may write those two bytes of a sized instance.** `hdr_spare`
has twelve writers today (`ts_rt.c` 1111, 1128, 1142, 1148, 1151, 2465,
5699, 5761, 12187, 12292, 12300, 12349): the remembered-slot protocol, the
remembered set's resets after a minor and a full collection, and defensive
`0xFF` stores in `obj_to_dictionary`, both `delete` entry points and
`props_delete_own`, several of them before any check of the object (the
second review found four that the first draft missed: an absent or refused
`delete` would have rewritten an old instance's extent). All of them go
through three helpers (`gc_cards_all`, `gc_cards_merge`, `gc_cards_reset`)
that leave a sized instance's bytes alone and remember it whole, and a gate
check (`tests/header_bytes_gate.sh`, run by the unit gate like the
inline-policy gate) fails on any other assignment to `hdr_spare` or
`inline_cap` in the runtime or the emitters. `ts_write_barrier_at` and
`ts_write_barrier_ptr` remember a sized owner whole instead of deriving a
slot from `inline_cap`; `gc_mark_common_props` scans a sized instance's
dictionary entries without the card window (there are rarely any; its
struct fields are scanned whole by `gc_mark_class_fields`).

**A sized instance is never shaped.** Heap instances start with
`TS_SHAPE_NONE`; the Rust emitter initialized stack instances and their
stack-check copies with `TS_SHAPE_EMPTY` whenever property caches are on
(production), and a property added to one would have taken the shaped path
and read the extent's low byte as in-object slots, overwriting fields (the
second review; parity disables the caches, so text parity cannot see it).
They start with `TS_SHAPE_NONE` too (the frozen emitter already writes 0).
Shapes change only from shaped states, and `ts_obj_adopt_layout` refuses
sized instances and anything not `TS_SHAPE_EMPTY`; the other readers of
`inline_cap` (`ts_obj_slot_ptr`, the slot growth of property additions,
the slot statistics) are shaped paths.

**The encoding is checked.** `ts_hdr_init_sized(h, bytes)` aborts with a
message when `bytes` is below `sizeof(ts_object)`, not a multiple of 8 past
it, or more than 65,535 words (`ts_sized_extent_words`): class
registration (`ts_register_class_meta`) checks every instantiated class's
size at startup, before any instance exists, and the public `ts_new_sized`
passes through the same check, which replaces the clamp to
`sizeof(ts_object)`; a stack instance's call folds it at compile time. (The
draft's static assertion per class struct would have needed the frozen
emitter's templates too, beyond the minimal fix.)

**A header-only instance stays unsized.** An instance of a class without
struct fields (a stack instance, or a heap one under
`TSAOT_EMPTY_CLASS_PLAIN=0`) has an extent of 0 words; today its size
equals `sizeof(ts_object)` and `ts_obj_is_sized` answers no. The helper
sets `TS_HDR_SIZED` only for a nonzero extent, so the answer stays the same
(the third review: with the class index off, a header-only instance
relinked behind a field-bearing prototype would otherwise pass the typed
guard of `ts_typed_slow` and read past its allocation).

**What the gate check proves.** It fails on a direct assignment to the
`hdr_spare` or `inline_cap` member outside the helpers (the two direct
`inline_cap` stores, plain allocation and `obj_abandon_layout`, go through
helpers too); it does not see writes through `pin_word`, whole-header or
containing-struct assignments, initializers, compound literals, bulk
operations or aliasing pointers. Those are audited and listed as the
lifecycle writes they are: the allocator's zeroing of runs and cells
(`ts_rt.c` 401, 416), stack functions' `memset` (1639), the emitter's
stack clearing, positional static literals (both emitters, `ts_rt.c`
4321), protect mode's and zap mode's poisoning of dead cells (5406). The
third review found no live-header copy.

## H1: what `size` did, and what replaces it

The header's `size` has 19 readers and writers in `ts_rt.c` and
`ts_rt.h`, plus initializers in both emitters, the runtime's
`TS_TYPEOF_STATIC` literals and the runtime tests (the review's inventory:
`ts_rt.c` 1238, 1256, 1642, 3722-3723, 4321, 5349, 5430, 5538-5539, 10662,
10674, 10685, 12267, 14875, 14892, 14904, 14915; `ts_rt.h` 147, 158, 162,
457; `emit_c.rs` 10151, 18403, 18420; `emit.ts` 223; `emitc.ts` 414, 4652;
`ts_rt_test.c` 597; `ts_sc_test.c` 16). `json_core.c`, the regexp and
unicode adapters and the tsc-ts host touch neither `size` nor
`remembered`.

1. **Heap accounting** (`gc_account_alloc`, `gc_cell_heap_bytes`,
   `gc_cell_die`, protect mode's quarantine, the G0 statistics): the cell's
   capacity: its size class's size for a small cell; for a large cell the
   bytes its run records (the request: large runs only unpoison and zero
   the request, so their slack is never exposed). The run kept the request
   in a `uint32_t` saturated at `UINT32_MAX`, and a UTF-16 string can ask
   for more: as built, the block records the run's slack instead (its
   blocks' bytes past the request, always below one block), so the request
   is exact at any size and the block table keeps 32 bytes per block.
   Protect mode's quarantine budget keeps counting a run's physical
   footprint. Allocation accounts the same capacity in the heap and
   old-generation counters, which drive full collections; the young
   trigger and the statistics keep counting requests, so minor collections
   come exactly when they did. The A/B reports collection counts and
   instructions as well as time.
2. **Is this a sized instance** (`ts_obj_is_sized`): `TS_HDR_SIZED`, set
   with the extent wherever a sized cell is made: `ts_new_sized_impl`'s
   sized path, before any pretenured prototype barrier (not the
   field-less class's plain path), the public `ts_new_sized` (the runtime
   tests use it with no class word), stack instances and stack-check
   copies in both emitters (also with the class index off); cleared only by
   a successful `obj_abandon_layout`. Relinking, `Object.setPrototypeOf` and
   class registration do not change storage and keep it. `cls != 0` is not
   a substitute: field-less classes' plain instances carry a class word.
3. **Is the instance as large as the layout** (`class_reg_for`,
   `class_field_lookup`: `o->h.size >= reg->min_size`; `prop_ic_fill_struct`;
   `obj_abandon_layout`'s area): the extent above, exact as `size` was. (The
   first draft used the class index word or the cell's capacity: stack
   instances have no block, instances made through `ts_new_sized` or with
   the class index off have no word, and a capacity admits a larger
   layout that the exact size rejects, exposing padding as fields.)
4. **The location cache's key** (`receiver_size`): the extent, which
   discriminates exactly as the size did.
5. **A string's in-place capacity** (`ts_string_storage_capacity`): a small
   heap string's class capacity (ASan builds zero only the request; the
   slack is unpoisoned, and the builders write the units they append and
   the terminator explicitly, keeping the reserved trailing code unit), a
   large one's recorded bytes, 0 for a static literal.
6. **Initializers**: positional header initializers lose their last member
   (static string literals in both emitters, `TS_TYPEOF_STATIC`); stack
   instances store `TS_HDR_SIZED` and the extent through one helper
   (`ts_hdr_init_sized(h, sizeof(S))`) instead of a size; stack functions and
   the stack-check test drop their size store (the test sets the flag); the
   runtime test asserting the remembered byte reads bit 0.

## H1: steps and verification

Two commits:

1. The flags byte (bit 0 everywhere `remembered` was), `TS_HDR_SIZED` and
   the extent, with every sized cell's initialization in the runtime, both
   emitters and the frozen templates (minimal fix); stack instances start
   unshaped; `ts_obj_is_sized`, the layout checks and the location cache
   read the extent; the card helpers and their gate check; the checked
   encoding; a large run's exact request; accounting uses capacities. The
   header keeps its `size` (still written, no longer read). Same language
   behavior; collection timing moves (capacity accounting).
2. `size` leaves the header: the 8-byte header and assertion, the positional
   initializers shortened in both emitters, the frozen templates and the
   runtime.

Before every build: delete the cached regexp, unicode and QuickJS objects
(`build/regexp`, `build/quickjs`, and each native build's copies): they are
reused when present, whatever header they were compiled against.

Gates for each commit: unit, parity (text only: the frozen templates
patched, identical output), bundler, selfconf, defaults, GC stress (ASan,
protect), conformance plain, strict and at every allocation under protect
mode; new targeted tests: stack instances with the class index off, the raw
`ts_new_sized` API, two incompatible layouts that share a capacity,
factories, subclasses, relinked instances and `delete` (also absent and
refused deletes, `Object.defineProperty` attribute changes and
`obj_to_dictionary` on old instances, each followed by a field read and a
collection), dynamic properties added to stack instances with property
caches on (emitted stack-check code included), the sized flag surviving
promotion and full collections, both empty-class modes, a module record
with more than 255 fields holding young dictionary values and Symbol keys,
written before and after its promotion and rescanned by minor and full
collections, the encoding's limits, header-only instances (stack, heap,
stack-check) relinked behind a field-bearing prototype and read and written
through a typed field with the class index off, the remembered-slot merge
and its full-scan fallback for plain objects, string growth into recycled small and
large slack under ASan and protect; tsc-ts and the
compiler rebuilt and run under protect mode, protect with a minor every 64
allocations and zap with one every 16 (outputs identical); A/B of both
programs (wall, instructions, collection counts, peak memory); the selfhost
milestone (the frozen typed analyzer's own IR byte-identical).

## H1 as built

Session 352. Commit 1: the flags byte, `TS_HDR_SIZED` and the extent, as
designed above, with `size` still written and never read. Commit 2: `size`
leaves the header (8 bytes, asserted), with its three writers and the
positional initializers of static strings in the runtime, both emitters and
the frozen templates. Where the build departs from the draft:

- **The encoding check** runs at class registration and in `ts_new_sized`
  (`ts_sized_extent_words`, aborting through `ts_sized_extent_abort`), not
  as a static assertion per class struct.
- **A large run's request** is kept as its slack in the block table
  (`gc_block.slack`), not a widened `bytes` field.
- **The young trigger** keeps counting requests, so minor collections come
  when they did; the heap and old-generation counters (full collections)
  count capacities.
- **Stack instances** are initialized by `ts_hdr_init_sized(&h, sizeof(S))`
  in both emitters (the frozen template's minimal fix drops the redundant
  `remembered=0` store); their shape is `0` with property caches on too.

Found on the way, not H1's: the class registry does not keep its
prototypes alive, and its index answered for a cell with its oldest
registration, so a prototype that took a dead registered prototype's cell
(a class evaluated per call registers a fresh prototype each time) found
the dead class's layout: its own fields went to the dictionary and the
collector scanned the wrong ones. A registration now replaces the entry
for its cell (`class_reg_index_put`). And with `TSAOT_CLASS_INDEX=0` a
sized instance relinked behind another class's prototype takes that
class's layout (only the class index word remembers the allocation class):
the relinks fixture reads its own fields as undefined there, as it did
before H1; production keeps the class index.

Tests: `gc/sized_header_layouts` (header-only instances relinked behind a
field-bearing prototype and used through its typed fields and methods,
subclasses, factories, converting, absent and refused deletes, attribute
changes, numeric fields), `gc/sized_header_relinks` (sized instances behind
smaller and larger layouts' prototypes, with the class index),
`gc/sized_header_big_record` (a 300-field class and a 300-binding module
record taking young values, dictionary entries and Symbol keys before and
after promotion), `gc/sized_header_stack_props` (stack instances, also
header-only, taking dynamic properties) and `gc/string_slack_growth`
(builders growing into recycled slack, 8-bit and UTF-16, small and large),
all in the GC stress filter; unit tests for the flag, the extent across
promotion, barriers and collections, exact layouts at one word apart, the
encoding's limits (a child process must abort) and the registry; and
`tests/cell_header_gate.sh` (in the GC stress gate) running the fixtures
with the class index off, property caches off, header-only instances as
unsized cells, whole-cell rescans, stack check, protect and zap modes with
frequent minor collections and a forced full-collection threshold. Each of
four mutations (card writes over a sized instance, shaped stack instances,
flagged header-only instances, the card window over a sized instance's
entries) fails at least one of them.

Measured, outputs identical throughout. Commit 1 against the commit
before it: tsc-ts (twelve pairs) wall 1.000, instructions 1.000, peak
memory 1.004; the TypeScript compiler (eight pairs) wall 0.998,
instructions 0.999, peak 1.000; the same collections (tsc-ts 107 minor and
3 full; the compiler 317 and 316 minor, 3 full), and the heap counted at
tsc-ts's third full collection 0.8% larger (capacities, not requests).
Commit 2 against commit 1: tsc-ts wall 0.989, instructions 0.998, peak
memory 0.947; the compiler wall 1.000, instructions 1.004, peak 0.953.
The old cells live at exit (the statistics build's resident walk) shrink
from 503.5 MB to 463.2 MB in tsc-ts (-8.0%; the walk above predicted
-7.0%) and from 573.6 MB to 539.8 MB in the compiler (-5.9%; predicted
-5.3%). Smaller requests fill the young generation's byte budget later:
tsc-ts runs 99 minor collections instead of 107, the compiler 295 instead
of 316; in the compiler two allocation sites fewer tenure, so more cells
are promoted by minor collections (mark edges +11%), which is where its
0.4% more instructions go (time unchanged).

## H2: sized instances without the property-map fields

A sized instance carries the common object header's property map, `props`,
`cap`, `len` and `prop_index` (24 bytes), for the rare dynamic property
added to it: of the 2.83 M objects tsc-ts holds at exit, 2.82 M are sized
instances and 923 own any property storage (the statistics build's
resident walk).
H2 moves the map of a sized instance into an owned sidecar: one nullable
pointer instead of 24 bytes, 16 bytes saved per instance (tsc-ts: the walk
above put H1 and H2 together at -94.1 MB of live cells, H1 alone measured
-40.4 MB). This is the review's direction: no address-keyed side table, no
extra young-death logging, payload tracing as it is.

### Layout

```c
typedef struct ts_propmap {          /* a named-property map */
  ts_prop* props; uint32_t cap, len;
  uint32_t* prop_index;
} ts_propmap;
typedef struct ts_obj_common {       /* every object kind's prefix, 48 bytes */
  ts_gc_header h; tsv proto;
  uint32_t cls, shape;               /* moved up: common to both layouts */
  union { ts_propmap map; struct { ts_prop* props; uint32_t cap, len; uint32_t* prop_index; }; };
} ts_obj_common;
typedef struct ts_sized_head {       /* a class instance's prefix, 32 bytes */
  ts_gc_header h; tsv proto;
  uint32_t cls, shape;
  ts_propmap* dyn;                   /* its own dynamic properties: NULL until the first */
} ts_sized_head;
```

`h`, `proto`, `cls` and `shape` keep one offset in both prefixes, so
everything that reads them (the property caches' shape guards, the class
index tests, the generated code's typed guards, relinking, integrity) works
on either. A new header flag, `TS_HDR_SIDECAR` (bit 2), says the map lives
behind `dyn`: set on every instance made from a class struct (heap through
`ts_new_sized`, stack, stack-check copies), sized or header-only, and kept
by `delete`'s conversion; `TS_HDR_SIZED` keeps its meaning (an extent above
zero). A header-only instance is now 32 bytes, smaller than an in-place map
needs, so it is a sidecar object too, never a plain one (which would read
its map past the cell). Generated class structs start with
`ts_sized_head header;`; the extent counts words after it; the emitters no
longer store `props`, `cap` and `len` at allocation (cells and stack structs
are zeroed, `dyn` starts NULL).

### Every access to the map

The compiler lists them: with the four fields renamed in a scratch copy,
the runtime fails to compile at 128 places in 39 functions, 13 more under
`TSAOT_RT_STATS`, a few in the unit tests, three emitter templates and the
frozen template. They fall in two classes.

- **Plain objects only** (no sidecar object reaches them; they keep the
  in-place fields): the shaped paths (`ts_obj_slot_ptr`, the inline
  property cache probes, `ts_write_barrier_at`'s slot computation, literal
  layouts: `ts_lit_store`, `new_object_layout_impl`,
  `ts_obj_adopt_layout`), prototype objects (`ts_clone_class_proto`),
  function-constructed instances (`ts_construct`'s slot estimate,
  `ts_construct_end`), typed arrays (`ts_ta_try_length`), the shape
  statistics, and `obj_to_dictionary` past its early return for unshaped
  objects.
- **Any object** (they go through `ts_propmap* m = obj_map(o)` for reads,
  `obj_map_w(o)` for writes, which allocates the sidecar as a payload owned
  by the object): the dictionary accessors (`obj_key_at`, `obj_val_at`,
  `obj_flags_at`), the index (`prop_index_capacity`, `_put`, `_rebuild`,
  `_reserve`, `_lookup`, which take the map), `prop_find`, `props_define`,
  `props_append_f`'s dictionary path, `props_delete_own`,
  `props_release_dead`, enumeration (`ts_prop_own_enum`,
  `count_own_enum_sym_props`, `inspect_own_sym_props`,
  `ts_get_own_property_descriptors`, `propbag_len` and `_prop`,
  `json_emit_prop_map_direct`), the out-of-line property caches
  (`prop_ic_probe_own`, `prop_ic_probe`, `prop_ic_fill`, `prop_add_lookup`,
  `prop_add_fill`, `ts_set_pic`), `obj_abandon_layout`, and the collector
  (`gc_mark_common_props`, the statistics' `g0_count_fate`).

`obj_map(o)` is `&o->map` for a plain object and `o->dyn` (or a shared
empty map) for a sidecar object: one test of the header byte the paths
already load. The shaped hot paths do not take it.

**A gate keeps it that way**: a script copies the runtime, renames the
in-place fields, compiles it (also under `TSAOT_RT_STATS`) and fails when a
function outside the plain-only list touches them; a new direct access in
generic code fails the build check, not a program.

### What changes besides the accessors

- **The collector**: `gc_mark_common_props` marks the sidecar payload, then
  the map's vector and index, then its entries; a sized instance stays
  whole (no card window), a converted sidecar object (below) keeps the card
  window over its dictionary entries.
- **`delete` of a struct field** (`obj_abandon_layout`): the fields and the
  own properties become dictionary entries in the sidecar (allocated if
  NULL), `TS_HDR_SIZED` clears, `TS_HDR_SIDECAR` stays; the struct area is
  dead space (it was in-object slots no dictionary reads). The 255-slot
  limit goes: the area no longer has to fit `inline_cap`.
- **Stack instances** allocate their sidecar with `malloc`, as their
  property vectors are today (`gc_owned_alloc` for an owner outside the
  heap).
- **The class registry and `ts_construct`**: sizes count from
  `sizeof(ts_sized_head)`; a class registered without fields allocates a
  header-only instance, whatever size it was registered with (the frozen
  untyped emitter registers `sizeof(ts_object)`).
- **The frozen emitter's templates** (the minimal fix the frozen-source rule
  allows): `ts_sized_head header;` and no map stores, so the selfhost bench
  keeps compiling and the parity stays byte-identical.

### Slices and verification

1. No behavior change, runtime only: reorder `ts_obj_common`, add
   `ts_propmap` and `obj_map` (always in place), convert the generic
   functions, add the gate. Generated code unchanged (parity trivially), A/B
   neutral.
2. The sidecar: `ts_sized_head`, `TS_HDR_SIDECAR`, `obj_map`'s branch and
   `obj_map_w`, the collector, `obj_abandon_layout`, header-only instances,
   the emitters and the frozen templates, the registry's base size.

Slice 1 as built (Session 352): `ts_propmap`, the reordered prefix (the
field names stay, through an anonymous union, for generated code), the two
accessors, and the 133 accesses rewritten at the positions the compiler
reported (`obj_map_plain` in the plain-only functions, `obj_map`
elsewhere); `tests/propmap_access_gate.sh` (in the unit gate) is the
renamed-copy check, for the plain and the statistics builds. Outputs
identical; tsc-ts wall 0.994 and instructions 1.000, the compiler wall
1.003 and instructions 1.000 (twelve and eight pairs).

Slice 2 as built (Session 352), as designed above, plus what the first
A/B asked for: `obj_map`'s test costs the TypeScript compiler 0.3% more
instructions and 0.8% more cycles where its plain objects go through the
generic paths (10.2 M cached property additions, the out-of-line property
caches, `prop_find`), so the paths that know their object is shaped (a
matched addition record or shape, `prop_find`'s shaped branch, a shaped
append) take `obj_map_plain`, the own-slot probe reads the map once, and
the collector tests the flag once (an instance without a sidecar has
nothing more to mark). New fixture `gc/sized_sidecar_props` (data,
accessor, Symbol and non-enumerable properties on young and old sized and
header-only instances, enumeration, deletes, frozen and sealed instances,
relinks, a 260-field instance) in the GC stress filter and the cell header
gate. Measured against slice 1, outputs identical: tsc-ts (twelve pairs)
wall 0.994, cycles 0.992, instructions 1.002, peak memory 0.943; the
compiler (ten pairs) wall 1.000, cycles 1.001, instructions 1.000, peak
0.988. Old cells live at exit: tsc-ts 463.2 -> 416.9 MB (-10.0%), the
compiler 539.8 -> 530.6 MB (-1.7%). With H1, tsc-ts's live cells went from
503.5 to 416.9 MB (-17.2%; the walk predicted -18.7%) and its peak memory
from 823 to 738 MB (-10.3%); the compiler's peak from 774 to 728 MB (-5.9%).

Gates for each: unit, parity, bundler, selfconf, defaults, GC stress (with
the cell header gate), conformance plain, strict and at every allocation
under protect mode; new targeted tests: dynamic properties (data,
accessors, Symbol keys, non-enumerable, frozen and sealed instances) added
to young and old sized and header-only instances, heap and stack, before
and after promotion, rescanned by minor and full collections; enumeration
(`Object.keys`, `entries`, `for-in`, spread, `Object.assign`,
`JSON.stringify`, `console.log`) of instances with dynamic properties;
`delete` of struct fields and dynamic properties, including instances
whose struct area is under three words and above 255; the property caches
on sidecar objects (own, absent, added); relinked instances with dynamic
properties; tsc-ts and the compiler under protect and zap modes; A/B (wall,
instructions, collections, peak memory); the selfhost milestone.

## H3: a class instance's prefix at 8 bytes

Session 374. Status: measured, designed, reviewed twice by an agent that did not write it (first three blocking, six
major and five minor findings; then three major and eight minor; the design below answers them, the last subsection
lists them); slice 1 built.
Follows H1 and H2 above and the compact prefix of Session 373 (Wave 9: a class instance's `ts_sized_head`, 32 bytes,
became `ts_compact_head`, 16, its prototype found by its class word and its rare own properties in the compact
extension table). Kaz: "オブジェクトのサイズを減らすなど基本的なところは見直せないですか", then "計測と設計から始めてください".

### Why

A class instance is a 16-byte prefix and its fields, and the fields are already tight: `int32` fields take four
bytes, and the AST's classes are smaller than tsgo's (an `Identifier` is 56 bytes; tsgo's `ast.Node` and its data
are two allocations, about 72). What Go has no counterpart for is the prefix, 25 to 40% of the common classes
(`Node` 48 bytes, `Symbol` 64, `NodeList` 40, `FlowNode` 48). `TSAOT_MEM_STATS=4` walks every cell slot at exit and
takes its request (a class instance's struct from the class registry, an array's cell with its in-cell elements, a
collection's or a function's fixed cell) and its size class now and with 8 bytes fewer. A slot keeps its header when
its cell dies (a young cell dies unvisited, the old sweep clears its bit), so after the full collection of
`TSAOT_MEM_STATS_GC=1` the walk also counts the cells whose bit is set, the live ones. Only class instances shrink:

| tsc-ts `--noEmit`, one thread | live cells | class instances, 8 bytes fewer: live / every slot | peak now (MiB) | tsgo |
|---|---:|---:|---:|---:|
| the TypeScript compiler | 145.2 MB | -15.1 / -16.4 MB | 276 | 235 |
| Hono | 76.5 MB | -7.2 / -7.7 MB | 162 | |
| Vue | 197.7 MB | -19.2 / -21.4 MB | 384 | 377 |
| Zod | 462.5 MB | -43.3 / -46.9 MB | 779 | 737 |
| Playwright | 308.7 MB | -30.2 / -32.1 MB | 515 | 473 |

A checker collects nothing, so with checkers every slot is in use: the compiler project's class instances -20.0 MB
with four checkers (of 231 MB of cells), -23.2 MB as it starts (ten, of 277). The peak holds garbage beside the live
cells, so expect between the two columns: about 5% on one thread, Vue under tsgo (about 364 MiB), Zod at it (about
734), Playwright still above (about 484), the compiler 261; 4 to 5% with checkers, where the gap to tsgo is
elsewhere (TODO.md, Session 374 (6)). (The design's first version counted every slot of every kind, -19.6 to -58.3
MB, and read that as the saving: the review found both.)

### Today's 16 bytes

| bytes | field | meaning | readers |
|---|---|---|---|
| 0 | `kind` | the cell's kind | everywhere |
| 1 | `mark` | the collector's mark (0/1) | 35 by name; the minor collection's filter, as a byte of a word |
| 2 | `gen` | young 0, old 1, non-heap 2, freed 3 | 152 by name; the filter's word; the positional initializers of static cells; the emitted stack instances (`gen=2`) |
| 3 | `flags` | eight bits, all taken (remembered, sized, sidecar, published, prototype, later-eval, young-logged, module namespace) | |
| 4-5 | `spare` | the allocation site (site pretenuring); 0 none | the allocators, promotion, `gc_site_count_dead_old`, the unit tests |
| 6-7 | `inline_cap`, `hdr_spare` | per kind: a sized instance's extent; a plain object's in-object slots and remembered card range; an array's `shift` prefix and its flags; a Set's weak and iteration bits | 30 sites |
| 8-11 | `cls` | the class index word (an interval per class and its subclasses), `TS_CLS_PROTO`, `TS_CLS_RELINKED` | the generated interval tests, before the kind is known |
| 12-15 | `shape` | 27 bits of hidden class, ext (27), compact (28), frozen (29), non-extensible (30), sealed (31) | 126 sites in the runtime; the generated shadow guards and literal checks; the frozen test of typed stores |

What reads the shape word whole: the property caches (own, prototype, absent, addition, the method site's shadow
test, the trap cache, the static-slot stores), and they rely on the integrity bits being in the word they compare (an
addition cache appends without an integrity test; a frozen receiver misses). A compact class instance's hidden class
is `TS_SHAPE_NONE` (0): it is never shaped, its own properties are a dictionary in its extension entry (key,
prototype, map), and no shape-keyed cache records it. Arrays, Maps and Sets are compact cells too (their prototypes
by kind), arrays `COMPACT | EMPTY` and shape-cache receivers. A field-less class's instance is a plain object with a
class word (`TSAOT_EMPTY_CLASS_PLAIN`); a class prototype is a plain object with `TS_CLS_PROTO`.

The site is not optional: `TSAOT_GC_SITE_PRETENURE=0` costs one thread of the compiler project +5.8% instructions
and +6.6% cycles.

### The layout

```c
typedef struct ts_gc_header {    /* 8 bytes, every cell */
  uint8_t kind;
  uint8_t state;   /* gen (bits 0-1: young 00, old 01, freed 10, non-heap 11), mark (2); for every object kind
                      also compact (3), ext (4), frozen (5), non-extensible (6), sealed (7); 0 in the others */
  uint8_t flags;   /* as now */
  uint8_t site;    /* a compact class instance: its allocation site's ordinal among its class's, 0 none */
  uint32_t cls;    /* every object kind: the class word as now; 0 in a kind that has none */
} ts_gc_header;
```

| cells | bytes 8-15 | size |
|---|---|---|
| a compact class instance (kind OBJECT, `state` compact) | its fields | 8 + fields (16 + fields now) |
| a plain object, a sized instance (`ts_sized_head`), every other object kind | the shape word (8-11); the site (12-13), `inline_cap` (14), `hdr_spare` (15) | as now |
| Symbol, BigInt, Proxy, coroutine | zero where an object's shape word is (`TS_CELL_ZERO_WORDS`); `state`'s object bits zero but a generator object's integrity bits, which a freeze sets (a Symbol's can be skipped: `Object.isFrozen` answers true for one) | as now |
| strings and the other kinds the object selector does not admit | as now after the 8-byte header | as now |

- **The class word moves to bytes 4-7 for every kind**, because the interval tests read it before they know the
  kind.
- **`state`'s five object bits are every object kind's, and a body's shape word repeats them.** A test of one bit
  (the frozen test of a typed store, a shadow guard, `ts_obj_proto`'s compact test, an integrity test) reads
  `state` for any kind, one load and one bit as the shape word's test is now, except where the path has loaded the
  body's word for its probe: the plain stores (`ts_set_pic_try`, the static-slot stores) take the integrity bits from
  that word (`ts_obj_integrity_plain`), where `state` would be one more load on the hottest plain store. A cache
  compares the whole word, the bits included, as now, through `ts_obj_shape_word(o)`: the body's word, or for a
  compact class instance, which has none, the word its `state` bits make with the hidden class `TS_SHAPE_NONE`, today's
  word for such a cell (`prop_ic_fill_shape` records an unsized receiver's word, a compact cell's among them, and
  `prop_ic_probe_own` validates such a receiver's cached slot by the key it holds, not by the word). The one test for that cell is
  `ts_obj_is_compact_instance` (kind OBJECT and the compact bit): arrays, Maps and Sets carry the bit and keep their
  word, and a test of the bit alone would drop their shape transitions. A path that has already found a plain object
  (not sized, not a sidecar) reads the body's word itself (`ts_obj_shape_word_plain`), as H2's paths read
  `obj_map_plain`: H2 measured what a needless test costs there (+0.3% instructions, +0.8% cycles of a compile); the
  reads that come before the kind test now (the fixed probe's identity, the static-slot stores, `object_copy_whole`,
  `ts_obj_adopt_layout`) move after it, whose bytes are in the header word they load anyway. The two copies are
  written together: `ts_shape_store`, `ts_shape_set_bits` and `ts_shape_clear_bits` write both (at creation; the ext
  setters; `ts_obj_add_integrity`; the arena's sized-run freeze, which becomes `ts_obj_add_integrity`; the rejected
  publish's undo, the one writer that clears an integrity bit), and a checking build compares them at every read. A
  class prototype's clone for a later evaluation (`ts_clone_class_proto`) copies its template's word through
  `ts_shape_store`, so its copies agree; the template of a class evaluated per call is never a program's value (each
  evaluation takes a clone), so it has no integrity bits to copy, as the V8 comparison
  `classes/class_prototype_integrity_per_evaluation.ts` checks. A `ts_obj_set_shape` on a compact class instance
  writes nothing (of its eleven calls only `obj_abandon_layout`'s reaches one, with NONE).
- **A compact class instance has a class word.** With `TSAOT_CLASS_INDEX=0` the emitter and `ts_construct` make
  sized instances (`ts_sized_head`), as `ts_new_sized` does for the unit tests and the frozen emitter; a conversion
  by `delete` sets the word to 0 and leaves the cell unsized, its struct area dead, as now. With the index on every
  class has one (the exporter breaks extends cycles), and the allocators enforce it: `ts_new_compact_impl`'s branch
  for word 0 takes the sized allocator.
- **The extent.** A compact instance's is its allocation class's struct size, by the word with `TS_CLS_RELINKED`
  masked; a converted instance has none; a sized instance keeps it in its body. The readers: the marker, where an
  indexed word already names the registration and the size test holds by construction (a relinked or word-0 cell
  takes the probe and the test, as now: H1's third review found what the test guards); the layout checks, the class
  field cache and the location cache, which are slow paths and read the registry.
- **The site ordinal.** The emitter numbers each class's allocation sites from 1 and gives them contiguous runtime
  ids: the site of ordinal k has the id `class_sites[class] + k`; the classes' blocks come first and every other
  site's id after them, so the two never meet, and the logs and the statistics, which print an id less one as the IR
  site, print it through the emitter's map. 0 is none, as the 16-bit site's 0 is now (the runtime's allocations
  without a site, the pretenured paths, stack instances; `obj_abandon_layout` sets it; `gc_site_note` writes 0 for the
  id 0 the allocators clamp to). The kinds that carry a site are listed, and every other kind has none: a compact
  instance by its ordinal, `class_sites[class of (cls & ~TS_CLS_RELINKED)] + site`; a plain object, a sized instance
  and an array in their bodies; a string, a Symbol, a BigInt or any other kind 0, which the header gives them now
  (promotion and the old sweep read every kind's site: a body's bytes 12-13 are a string's hash, and a site read
  there would push sites back to young). `ts_cell_site` dispatches on the kind and the compact bit, not on the word
  (a field-less class's instance is a plain object with a word). `gc_site_note`, which the runtime's site-taking
  allocators call with a runtime id, writes the difference into a compact instance and the id into every other cell;
  the inline allocators take the ordinal as the emitter's constant, so they load no table. A class allocated at more
  than 255 sites gives the sites past its 254th one runtime id, so its allocation counts and its survivals meet at one
  entry. (tsc-ts: 858 classes with sites, the most 62, `NodeList`.)
- **gen's encoding keeps the barrier's tests single bits.** The barrier of every typed boxed store tests the owner
  first: "old" is bit 0 set and bit 1 clear (two branches where there is a compare and a branch now; on x86 two
  tests where one compare with memory does it, and the A/B is the development machine's ARM64); "the value is young"
  is bit 0 clear, one bit where there is a compare with zero now (a freed value reads young there and is remembered
  for nothing: the barrier alone may take the single bit, every other test of young stays exact). The filter's word
  becomes `hw & (0x0700 | PUBLISHED << 16)` with the freed test on bit 1 of byte 1, its cost unchanged. No reader
  orders or indexes by non-heap and freed (the tests `> TS_GEN_OLD` and `<= TS_GEN_OLD` take the two alike), and
  the literal 2s are in the emitters and the tests, named since slice 1.
- **The card range** is a plain object's alone: `gc_cards_*` select a kind-OBJECT cell that is not sized, which
  takes in a converted instance and a header-only one, both compact cells whose bytes 8-15 are fields in H3; they
  select by `!ts_obj_is_compact_instance` too, and `gc_remember` tests sized before it reads the byte.
- **The per-kind word's clearing** (`ts_kw_clear`, ten allocators) zeroes bytes 4-7 now, the class word's bytes in
  H3: it clears the body's word, and a compact instance's allocators clear nothing past the header.
- **The fork build's shared publish walkers** (`publish_walk_shared`, up to four on one process's cells) claim a cell
  by its mark: in `state` the claim is an atomic fetch-or, and every later write of the claimer to `state` (the
  integrity bits, the mark, the gen) an atomic read-modify-write, so the C model has no race. The OS-thread build's
  publish runs on the owner alone; a reader of another isolate's published cell reads the same bits. One case is a
  real new risk, a mutable cell an arena hands over unfrozen (a known model gap): a reader freezing it would now
  write the byte the owner's collector marks in, so `TSAOT_ARENA_CHECK=1` belongs to the slice's gates.

### Alignment and cache lines

Kaz: "アライメントには気をつけてください。これをミスるとキャッシュミスが多発します。オブジェクトの構造を変えると遅くなるケースがあるとすればこれです".
A cell sits at a multiple of its size class from its block's start (64 KB, so line-aligned), and the size decides how
often a cell spans one 64-byte line more than it must. Lines per cell, averaged over the positions:

| size | 32 | 40 | 48 | 56 | 64 | 72 | 80 | 88 | 96 | 104 | 112 | 120 | 128 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| lines | 1.0 | 1.5 | 1.5 | 1.75 | 1.0 | 2.0 | 2.0 | 2.25 | 2.0 | 2.5 | 2.5 | 2.75 | 2.0 |

So 8 bytes fewer is not faster by itself: 40 → 32 (NodeList), 56 → 48 (Identifier) and 72 → 64 touch fewer lines, 48
→ 40 (Node, FlowNode) the same, but 64 → 56 (Symbol) goes from one line to 1.75, 128 → 120 from 2.0 to 2.75, 32 → 24
from 1.0 to 1.25, 96 → 88 from 2.0 to 2.25. The rules:

- **A class whose lines per cell would grow keeps its size** (its struct padded to it), unless the A/B of cycles on
  the projects says otherwise; the census gives what that keeps back (Symbol: 1.1 of the compiler project's 15.1 MB on
  one thread, 5.3 of Zod's 43.3).
- **The header never straddles**: 8 bytes at an 8-byte boundary are in one line, where today's 16-byte prefix is split
  for one cell in eight of the odd-multiple sizes (24, 40, 56, ...: the kind and `state` in one line, the class word in
  the next, both read by a typed guard).
- **Alignment stays 8**: every 8-byte field at a multiple of 8 (the prefix is 8), and `ts_compact_head` keeps
  `aligned(8)`, since an 8-byte header with a `uint32_t` member is 4-aligned by itself and a class of `int32` fields
  alone would make a 4-aligned stack instance; static asserts on every generated struct (`_Alignof == 8`, its size a
  multiple of 8).
- **Measured by cycles** (they carry the misses; instructions do not), on the five projects, with the lines per cell of
  the live census beside.

### What changes

- The emitter: the struct header type (fields at offset 8), the allocation and stack-instance initializers (`state`
  and `site` instead of `mark`, `gen`, `shape` and `spare`; the non-heap gen by name), the string literals' header
  initializer (designated), `ts_store_frozen`, the shadow guards and the literal checks through the accessors, the
  site ordinals and `class_sites`, compact instances only with the class index; the frozen emitter's templates (the
  minimal fix the frozen-source rule allows, as for H1: their positional initializers and `gen=2` would otherwise
  compile with another meaning).
- The runtime: `mark` and `gen` (done, slice 1), the shape word and its bits, the per-kind words (`spare`,
  `inline_cap`, `hdr_spare` per kind: the site, the in-object slots, the card range, the array's front and flags, the
  Set's bits, the extent), each through accessors whose fields the compiler can hide (as `tests/propmap_access_gate.sh`
  and `tests/header_access_gate.sh` do); the static initializers designated, and a gate that no positional one is
  left; the packed filter; `TS_CELL_ZERO_WORDS` over the class word, the shape word's offset and `state`'s object
  bits; `ts_array_adopt_layout`, whose whole-word comparison with `TS_SHAPE_EMPTY` has failed since Wave 9 made
  arrays compact (the body's word keeps the compact bit under the mirror, so it stays dead: its fix is a change of
  its own, with its own A/B).
- Not changed: the size classes, the collector's bitmaps and runs, the value representation, the published graphs'
  protocol.

### Considered and not taken

- **The integrity bits in the class word's high bits**: every interval test would mask them (one more instruction
  in every typed guard), and a frozen instance (every published AST node) would otherwise fall out of its interval.
- **The object bits in `state` for class instances only, the other kinds in their body's word** (the review's first
  suggestion): sound, but a test of one bit on a value of unknown kind (the typed store's frozen test, the shadow
  guards) would first ask which kind it has; mirroring the bits in every object kind's `state` keeps those tests one
  load and one bit.
- **A hashed site in the free byte**: 16 K sites in 256 buckets mix the decisions of unrelated sites.
- **Pretenuring by class instead of by site**: one decision for every site of a class; the ordinal keeps the exact
  site for the same byte.
- **Arrays at 40 bytes**: their two in-cell elements need 8-byte alignment after `data`, `len` and `cap`; the
  `front` byte, the flags and the shape would have to go into `len` and `cap`'s high bits. Arrays would be 10 to 15%
  of the live saving (-1.1 to -6.9 MB on one thread); left for after H3.

### Slices and verification

1. Accessors only, the runtime's code the same (the disassembly of `ts_rt.c` compared, as below), the generated code
   compiling to the same: `mark` and `gen` (built); the shape word and its bits, with `ts_obj_shape_word` and the
   plain form; the per-kind words; the static initializers through one macro. Each with its hiding gate.
2. gen's encoding (non-heap 3, freed 2), the names in the emitters and the frozen templates. A/B.
3. `state`: mark, gen and the object bits in one byte (the copies, the checking build, the atomic claims, the filter,
   the designated initializers). Still 16 bytes. A/B: the barriers, the marker, the filter.
4. The site ordinals: the emitter's numbering and `class_sites`, the collector's lookup; measured against the 16-bit
   site (instructions and cycles of one thread, the collections' promotions).
5. The prefix in two steps. 5a: the class word at bytes 4-7, the other kinds' words into their bodies, class instances
   padded to 16 bytes (their fields where they are): every kind moves, and the A/B is neutral or the move is wrong.
   5b: the padding off, `ts_compact_head` at 8 bytes, the generated structs, except the classes whose lines per cell
   would grow ("Alignment and cache lines"); the memory measurement and the A/B of cycles.

Each slice: the conformance suite default, strict and under the proof-check build; the frozen emitter's parity
(`scripts/emitc_diff.sh`) where its templates change; the runtime's unit tests (they
read `spare`, the extent bytes and `ts_obj_sized_bytes` of word-0 instances); the hiding gates and
`tests/header_bytes_gate.sh` (its helper list moves with the bytes); the GC stress and its knobs (hosted); the threads
suite, a forced shared publish (`TSAOT_PUBLISH_SHARE_BYTES`, `TSAOT_PUBLISH_SHARE_AFTER`), `TSAOT_PUBLISH_PROTECT=1`
and `TSAOT_ARENA_CHECK=1`; from slice 5b an ASan run (header-only stack instances become 8 bytes); the frozen
emitter's selfhost build; tsc-ts's 25 comparisons (`tsc_ts_up_same.sh`), its instructions and cycles on one thread,
and its peak in the three shapes on five projects; the walk above against the measured peak.

### Slice 1 as built: mark, gen, the shape word and the per-kind word

Every access to `mark` and `gen` by name in the runtime (187 sites in `ts_rt.c`, `ts_rt.h` and `node_host.c`, 16 in
its tests) goes through `ts_hdr_mark`, `ts_hdr_gen`, their setters and `ts_hdr_claim_mark` (the shared publish
walker's atomic claim). They are macros over the fields for now: as inline functions they changed three inlining
decisions in the build without isolates (the allocation of `ts_new_object_impl`'s pretenured path among them); as
macros the runtime's code is the same as before in the four builds compared (`TS_ISO_MODE` 0 and 3, the statistics
build, the stack-check build: the disassembly of `ts_rt.c` at `-O2` is identical). The fields keep their names, so the
generated code and the frozen emitter's templates are unchanged until the state byte. `-DTS_HDR_ACCESSORS_ONLY` hides
the names, and `tests/header_access_gate.sh` (in the runtime tests) compiles the runtime and its tests that way.

Two forms reach the two bytes without a name, and the gate does not see them (the review found both): the minor
collection's filter, which loads kind, mark, gen and flags as one word (its masks are now `TS_HDR_WORD_*` beside the
header, the code unchanged), and the positional initializers of static cells (`TS_TYPEOF_STATIC`, `TS_TAG_STATIC`,
every string literal the emitters write). Both change in slice 3.

The shape word of an object prefix (ts_obj_common, ts_sized_head, ts_compact_head) goes through `ts_shape_*`
(127 sites in the runtime and 8 in its tests): a test of one bit or several (`ts_shape_compact`, `_ext`, `_frozen`,
`_integrity`, `_bits`: 35), the hidden class (`ts_shape_id`, in `ts_obj_shape_id` alone), the whole word
(`ts_shape_word`, 45, for a cache's key and compare or a receiver of any kind) or its plain form
(`ts_shape_word_plain`, 9: after the inline probes' plain test, after `obj_shaped`, a class prototype's template, an
array), the writes (`ts_shape_store`, `_set_bits`, `_clear_bits`: 33) and the layout asserts' `offsetof` (4). The Rust emitter writes the shadow guards and the stack instances' initializers through the same
accessors and names the non-heap generation (`TS_GEN_NONHEAP`, not 2). `TS_HDR_ACCESSORS_ONLY` hides the member too.
The code is the same: `ts_rt.c`'s disassembly in the four builds, and the 18 conformance programs whose generated C
changed (38 class fixtures, default and stack-check emission) compile to the same objects.

The header's per-kind word (`pin_word`, `spare`, `inline_cap`, `hdr_spare`: 79 sites in the runtime, 8 in its tests)
goes through `ts_kw_*` (clear, the site, the two bytes, their writes), which is all slice 5a moves into the body of
every kind that keeps the word; where the kind's meaning matters the kinds' helpers already said it (`ts_array_front`,
`gc_cards_*`, `ts_hdr_init_sized`, `ts_set_is_weak`) and now say it through these. The readers that do not know a
cell's kind, the collector's survival counts, read `ts_cell_site`; `gc_site_note` writes `ts_cell_set_site`; the compact
instances' allocators `ts_compact_set_site`: the three that slice 4 makes dispatch. `tests/header_bytes_gate.sh` keeps
the byte writes to its helpers by the accessors' names. The code is the same in the five builds compared (the four
above and the statistics build without isolates).

The static cells' headers (`TS_TYPEOF_STATIC`, `TS_TAG_STATIC`, every string literal the Rust emitter writes) are
`TS_HDR_STATIC_INIT(kind)`, a designated initializer, and the gate refuses a positional one outside the frozen
emitter's templates. After the second review: the plain stores (`ts_set_pic_try`, the static-slot stores) read
the integrity bits through `ts_obj_integrity_plain`, from the word their probe loaded; `ts_obj_is_compact_instance` is
the one test for the cell without a word (arrays, Maps and Sets carry the compact bit too); the young filter's
big-endian branch, which the little-endian gate never compiled, and the GC stress's `lazy_async_finalize.c` go through
the accessors, and the gate compiles the latter. The runtime's objects, and the 38 class fixtures' programs under the
two headers, are byte-identical.

### Slice 2 as built: gen's encoding

`TS_GEN_NONHEAP` is 3 and `GC_GEN_FREED` 2, so that bit 0 says old or non-heap and bit 1 non-heap or freed. Every
reader compares with the names (the two that order, `> TS_GEN_OLD` and `<= TS_GEN_OLD`, take non-heap and freed
alike, and so does the young filter's test of bit 1); the frozen emitter's stack-instance template wrote the non-heap
generation as 2, which now means freed, and names it (the minimal fix the frozen-source rule allows). The runtime's
unit tests, the gates and the GC fixtures pass; the A/B waits with the next slices' (Kaz: the machine is another
session's for now).

### Slice 3 as built: the state byte

The header is `kind`, `state`, a zero byte, `flags`, the per-kind word; the class word and the shape word stay at
bytes 8-15, so the prefix is still 16 bytes. `state` holds gen (bits 0-1), the mark (2) and every object kind's ext
(3), compact (4), frozen (5), non-extensible (6) and sealed (7): the shape word's bits 27-31 shifted down by 24, so one
shift maps either copy to the other (the design had compact and ext the other way round).

- `ts_hdr_gen`, `ts_hdr_mark` and their setters read and write the byte; a new cell's header takes
  `ts_hdr_init_state`, one store (21 allocators, the emitters' stack instances). A cell of the unzeroed runs keeps
  its previous occupant's header until it is written, so a read-modify-write there would have carried a dead
  cell's frozen or ext bit into the new one.
- The barrier tests single bits (`ts_hdr_is_old`, `ts_hdr_barrier_young`) in the header's inline paths: the field
  store's, the slot store's, the array element store's, the literal stores.
- The fork build's shared publish walkers claim a cell with an atomic fetch-or of the mark, and the claimer's later
  writes of the byte (the frozen bit, young to old) are atomic too; it leaves the mark its claim set.
- The shape's bit tests read `state`; `ts_shape_store`, `ts_shape_set_bits` and `ts_shape_clear_bits` write both
  copies, `ts_shape_set_id` the hidden class alone. The checking build (`-DTS_VALUE_CHECK`) compares the copies at
  each test of a bit and stops on a difference (a write of one copy stops at the next test, checked).
- The young filter's word: mark and gen are byte 1's low three bits (`0x0700`), the freed test its bit 9, the flags
  byte 3 as before.
- The frozen emitter's templates take `TS_HDR_STATIC_INIT`, `ts_hdr_init_state` and `ts_shape_store`, the minimal fix
  the frozen-source rule allows: their positional initializers would have read young, and their `mark` and `gen`
  fields are gone.

Checked: the runtime's unit tests and gates; the basic tier, the GC and class fixtures (234, default); the checking
build over the GC, class, object, `Object.*`, `defineProperty`, array and collection fixtures (422, default and
strict). The rest is hosted, and the A/B waits (Kaz).

### Slice 4 as built: the site ordinals

The emitter numbers the heap allocation sites before it emits (`SiteIds`): each class's compact-instance sites first,
in class-word order, as a block of runtime ids (the site of ordinal k is `base[word] + k`, the 255th and later sharing
the 255th), then every other site the runtime counts (object and array literals, the sized instances') in IR order;
a site seen with two class words counts as an other site. The compact allocators take the ordinal as a constant and
write it into the header's byte 2 (`csite`) beside the 16-bit id; the generated `TS_CLASS_SITE_BASE` (by class word)
is registered with the classes (`ts_register_class_sites`). The collector's `ts_cell_site` takes a compact instance's
site from its ordinal and its class's base, a plain object's, a sized instance's and an array's from the 16-bit id,
and gives every other kind none (review N1); the checking build compares the ordinal's id with the 16-bit id at every
read. A converted instance's ordinal is cleared; `gc_site_note` beside `ts_new_compact_impl` writes the ordinal of a
compact cell and leaves a field-less class's plain instance the id alone. The logs and the statistics print the
runtime id. Still 16 bytes: the 16-bit id stays in a compact instance's header until slice 5 takes it out.

### Slice 5, the preparation: the class word through accessors

The class word is read and written through `ts_obj_cls`, `ts_obj_set_cls` and `ts_obj_or_cls` (63 runtime sites,
the Rust emitter's interval tests, dispatches and stack initializers), and `TS_HDR_ACCESSORS_ONLY` hides the member.
Macros over the member now, so the code is the same (`ts_rt.c` byte-identical in four builds, the 17 class fixtures'
programs whose C changed byte-identical). When the word moves into the header, the accessors take it through
`ts_gc_header*`, one struct view for every kind: today the runtime and the generated code reach it through
`ts_object*` and `ts_compact_head*` alike, two unrelated struct types whose same-offset fields clang's type-based
alias analysis may take for two objects (the lesson of `field_struct`).

### Slice 5a as built: the move, every prefix still 16 bytes

The header is `kind`, `state`, `csite`, `flags` and the class word (bytes 4-7), for every kind; an object prefix
continues with its shape word (8-11) and its per-kind word (`ts_kword`, 12-15), then what it had (a plain object's
prototype and map at 16 and 24, a sized head's prototype and sidecar). A compact class instance is still 16 bytes,
its shape word and per-kind word where every other object's are. The cells that embed no prefix (Symbol, BigInt,
Proxy, a coroutine) keep zero where the shape word and the per-kind word are (`TS_CELL_ZERO_WORDS`), and the class
word, now the header's, is zero in them. Every access goes through one struct view: the class word through
`ts_gc_header`, the shape word and the per-kind word through `ts_obj_head`, whatever the prefix's own type. The
accessors were all that changed (the emitter's output is the same text as after slice 4); the sizes and offsets are
asserted.

### Slice 5b as built: a compact class instance's prefix at 8 bytes

`ts_compact_head` is the header alone; arrays, Maps and Sets, which used it as their prefix, take `ts_obj_head` (16
bytes, as before). A compact class instance has no shape word and no per-kind word:

- its shape is its state bits: `ts_shape_word` builds the word (hidden class NONE), the writers write the state alone
  (`ts_shape_store` by the kind and the word's compact bit, the others by `TS_HDR_IS_COMPACT_INSTANCE`), and the
  checking build stops on a plain form or a per-kind word read of such a cell (`TS_BODY_CHECK`);
- its site is its ordinal (`csite`): its allocators and `gc_site_note` write no 16-bit id, and `ts_cell_site` reads the
  ordinal and its class's base, 0 without either;
- its extent is its class's struct size (`ts_compact_instance_bytes`, by the class word with `TS_CLS_RELINKED`
  masked); the marker's fast path takes an indexed, unrelinked instance's registration without the size test, which
  its class makes true;
- the card range is a plain object's: the card helpers, `gc_remember` and the rescan leave every sidecar cell (a
  compact or a converted instance) whole, and `gc_hdr_unsize` writes no bytes of one;
- it needs its class word: the emitter makes compact instances with the class index only (`TSAOT_CLASS_INDEX=0`
  builds sized ones), and `ts_new_compact_impl` stops on a word 0 with fields.

The emitter pads a class struct of 24, 56, 88 or 120 bytes by 8 (`ts_line_pad_`), so that no class spans more
lines per cell than it did ("Alignment and cache lines"; `TSAOT_LINE_PAD=0` pads none, for the A/B), and asserts
every class struct 8-byte aligned and sized (`TS_CLASS_LAYOUT_ASSERT`). Checked: the unit tests, the gates, the 444
fixtures default and under the checking build with a minor collection every 64 allocations. Not yet measured (Kaz):
the peak, the cycles, the lines per cell of the live census.

### The review (Session 374)

The first version was reviewed by an agent that did not write it, from the code at `c1def76`. What it found, and
where the design above answers:

- Blocking: the caches read the whole shape word of receivers that can be compact instances (the absent caches first
  in `ts_get_pic_checked`, the prototype read, the addition caches behind `!ts_obj_is_sized` alone, the method site's
  shadow test inlined in generated calls, the static-slot stores before their kind test): a field read as a shape
  would answer for a property that exists, silently. `ts_obj_shape_word` and the hiding gate.
- Blocking: where each kind keeps its bits was not said, and arrays, Maps and Sets are compact too; either reading
  broke the addition caches (a frozen array appended to) or the integrity tests. The object bits in every object
  kind's `state`, the body's word repeating them.
- Blocking: the positional initializers of static cells compile unchanged with another meaning (a literal young, its
  flags `SIZED`). Designated initializers and a gate.
- Major: the minor collection's filter reads the header as one word (a young instance skipped and freed while live).
  Slice 1 put its masks beside the header; slice 3 rewrites it.
- Major: the extent by the class word has no source for word-0 instances (`TSAOT_CLASS_INDEX=0`, `ts_new_sized`,
  the unit tests, the frozen emitter), and its readers were listed wrong. Compact instances need the class index;
  the readers are listed.
- Major: the ordinal was not exact where the 16-bit site is (no-site cells, converted instances, the relinked bit,
  `gc_site_note`'s runtime ids, a field-less class's plain instance, the ids' contiguity, more than 255 sites).
  Each is answered under "The site ordinal".
- Major (performance): gen beside other bits would cost the barrier's tests an instruction each, and the generic
  accessors would add a load and a branch to paths that know their kind. The encoding, and the plain forms.
- Major: the measurement counted dead slots and the headline used the column of every kind. Both corrected above.
- Major: the slices needed the gates and runs listed above, and slice 4 (now 5) split so that the move is checked
  apart from the saving.
- Minor: the shared publish walker writes `state` after its claim (atomic writes); a compact instance's hidden class
  is NONE, its extension entry has no shape (the wording above); Sets' bits in `hdr_spare` (the table);
  `ts_array_adopt_layout`'s dead path (fixed first); `TS_CELL_ZERO_WORDS`'s reach (the table).

The second pass, from the code at `e1b86f9`, found the revision sound in its main choices, and:

- Major: the site's reader took every kind's body (a string's hash read as a site would push sites back to young
  for good, silently). The kinds that carry a site are listed, every other kind's is 0.
- Major: a clone of a class prototype copied its template's whole word, which a body-only write would leave
  disagreeing with `state`. The shape writers write both copies; the template of a per-evaluation class has no
  integrity bits, which a new V8 comparison checks.
- Major (performance): a test of one bit in `state` would add a load to the plain stores, which have loaded the body's
  word. `ts_obj_integrity_plain` (built).
- Minor: one test for the compact class instance (`ts_obj_is_compact_instance`, built); the site writes (0 for 0,
  the allocators' direct writes, the ordinal as a constant, the ids' disjointness, the logs' `id - 1`); the card
  range of compact cells and `gc_remember`'s order; the gate's gaps (the young filter's big-endian branch, the GC
  stress's test, a literal 2, the filter's `& 0xFF`: built); a generator object's integrity bits; wording (what
  matches a compact cell's word, what `gc_remember` tests again, the barrier's single bit, `ts_array_adopt_layout`,
  x86); the word-0 invariant enforced at the allocator; the reads before the kind test, which move after it.

