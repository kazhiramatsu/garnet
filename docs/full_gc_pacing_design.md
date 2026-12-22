# Full-collection pacing by reclaimed fraction

Implemented in Session 350 (build `x38`, relinked from `x37`); runtime
only (`runtime/ts_rt.c`, the retarget after a full collection). The
knob `TSAOT_GC_FULL_THRESHOLD_BYTES` still pins the threshold.

## Finding

The profile of `x37` puts the collector at 15% of the samples
(`gc_mark_common_props` 71, `gc_mark_visit` 48, `gc_scan_cell` 38,
`gc_alloc` 38, `gc_free_cell_payload` 24, `ts_gc_collect` 17). The
statistics count 399 minor and 6 full collections per compile, 498 ms of
pauses, the longest 100 ms. The full threshold starts at 16 MB and
doubles after each full collection (`next = live * 2`), so the six run at
heaps of about 16, 32, 64, 128, 256 and 512 MB: the early ones mark a few
MB, the last two mark 250-480 MB of live data, and the compiler's old
generation holds little garbage (125 MB promoted per compile against
486 MB live at the end), so those collections reclaim little.

A quick knob trial on the `x37` binary (`--noEmit`, three alternating
runs each): the default 3.83/3.91/3.94 s; a pinned threshold of 2 GB
(no full collection) 3.75/3.78/3.81 s; 4 GB 3.73/3.76/3.78 s; 600 MB
3.72 s; peak RSS 744 MB against 767 MB without any full collection. The
nursery knobs read worse (16 MB +0.7%, 64 MB +2.7%), as in the earlier
sessions.

## Change

After a full collection the next threshold is `live * 2` as before when
the collection reclaimed at least a quarter of the heap, and `live * 4`
when it reclaimed less: a heap that is mostly live keeps growing, and
collecting it again soon only marks it again. The headroom floor
(`live + 4 MB`) and the pinned-threshold knob are unchanged. The
statistics build records the first 32 full collections (heap bytes
before and after, the next threshold, the pause) and prints them at
exit (`full_gc #n: ...`).

## Verification

GC stress gate (all phases), conformance (all tiers), unit tests; the
compiler's outputs validated against Node. The compiler A/B (`x38`
against `x37`) and the full-collection trace are in the TODO entry.

## Results

Full collections per compile 6 -> 3: the trace reads 16.8 -> 15.4 MB
(2.7 ms), 61.7 -> 61.2 MB (9.0 ms), 244.8 -> 243.9 MB (40.7 ms), each
reclaiming about nothing, so each quadrupled the threshold; pauses 498
-> 384 ms, the longest 100 -> 41 ms; minor collections unchanged (401).
Compiler A/B, `x38` against `x37`, two rounds of three alternating runs
(outputs validated, diagnostics zero): 4.734 vs 4.868 s and 4.752 vs
4.865 s median wall, all six pairs between -2.0% and -3.1%; peak RSS 811
-> 821 MB. Node 3.27-3.29 s, so 1.44x Node.

## The factor as the inverse of the garbage fraction (session 352)

With the compiler at three full collections per compile, the third (195 ->
189 MB, 40 ms) still ran in the bind phase: it marked the parsed AST, almost
all of it live, for 6 MB. A fixed factor of four after a low-yield collection
only delays the next useless one. The next threshold now follows what the
collection measured: the growth factor is the inverse of the fraction
reclaimed (half garbage: 2x, as before; 20%: 5x; under an eighth: the maximum,
`TSAOT_GC_FULL_FACTOR_MAX`, 16), so a heap that grows by live data is left
alone in proportion to how little a collection would reclaim, and the memory
spent on the deferral is bounded by that garbage fraction. The threshold stays
at or under an eighth of physical memory unless twice the live heap is more,
so a long-lived process still collects before the machine does. This is a
policy over measured survival, like V8's heap growing factor; it looks at no
object kind.

The compiler: full collections 3 -> 2 (16.8 -> 13.4 MB, 2 ms; 53.6 -> 48.7 MB,
8 ms, 9% reclaimed, next threshold 780 MB), pauses 163 -> 118 ms. A/B, four
alternating pairs, outputs identical: 25.13 -> 24.59 G instructions (-2.2%),
cycles -4.7%, wall 1.45 -> 1.36 s; peak RSS 602 MB both.

## A program's own request (session 376)

A young collection costs by what survives it. A compiler that checks once keeps most of what it makes until it
exits: tsc-ts on one thread spent 23 ms (the compiler project), 30 (Vue), 53 (Zod), 40 (Playwright) and 481
(vscode) in collections that reclaimed little, a tenth of its cycles. The runtime cannot know that from the first
collections (a parser's tree survives in a language server too, where the next request makes it garbage), the
program does: `youngBudget(mb)` of `garnet:shared` raises the calling isolate's young budget, in bytes, cells and
payload, and the full collection's trigger above the heap plus that budget, since a full collection in the middle
of it is the work the request is there to avoid. It never lowers a budget, and the environment's settings win.

- The budget has to hold the phase. One late collection of a large nursery marks survivors that have left the
  caches: 256 MB cost the five projects more (one collection, 64 to 178 ms) than the default's many.
- tsc-ts's driver asks for an eighth of the memory limit, at most 4 GB, and only where that is 1 GB or more; not
  under `--watch`, `--build` or the API server, whose programs die one after another.
- One thread, five projects: instructions x0.925, cycles x0.920. Peak resident set 266 -> 290 MB (the compiler),
  368 -> 455 (Vue), 155 -> 161 (Hono), 747 -> 868 (Zod), 495 -> 557 (Playwright).
