# tsc-ts as upstream has it now, under garnet

Since Session 372 the tuning is done on upstream's current tsc-ts (vercel-labs/tsc-ts `8c3ea91`, version
0.2.0, TypeScript 7.1.1-rc), the version tsrs is of (7.1.0-beta): `docs/TODO.md`, Session 372. The benchmark's
earlier base, `c002e8e` (7.0.2) with the twenty patches of `../patches`, stays as it is for reference.

This directory is the garnet entry for those sources (`garnet/`, `tsconfig.json`) and the changes to them
(`patches/`), which `scripts/build_tsc_ts_native.sh` takes with `TSAOT_TSC_TS_ENTRY`:

    git -C build/tsc-ts fetch origin
    git -C build/tsc-ts worktree add --detach "$PWD/build/tsc-ts-up" 8c3ea91
    TSAOT_TSC_TS_ENTRY="$PWD/benchmarks/tsc_ts_native/upstream" TSAOT_PGO=off TSAOT_UNITS_JOBS=3 \
      TSAOT_NATIVE_CC='cc -O2 -gline-tables-only -fomit-frame-pointer' \
      scripts/build_tsc_ts_native.sh build/tsc-ts-up build/up

`TSAOT_PGO=off`: the comparison is a plain build against tsrs without a profile. Without it the build is
profile-guided as the benchmark's (trained on the compiler project's check; give it `TSC_TS_LIB_DIR`, the
worktree has no libraries of its own): a bonus, 10 to 15% (Session 372: the compiler project 200 to 174 ms,
one thread 655 to 559). `TSAOT_TSC_TS_PATCHES=0` builds upstream's sources as they are (the entry runs them
too: `runEntry` ignores the arguments it does not have).

The entry calls upstream's `runEntry` with garnet's workers: parse threads are shared workers, a checker gets
a young budget its run fits in, the threads of a kind are started together (`Worker.startTogether`), and a
parse thread works on a file in an arena (`garnet:arena`). `@scriptc/experimental`'s `LifetimeRegion` is a
pass-through (the API server's), `Int32` a number.

## Measuring

- **Against tsrs, lined up** (the same libraries, plain builds, the same shapes of a run):
  `scripts/tsc_ts_vs_tsrs.py --tsc-ts up=build/up/tsc-ts --static up`. A build reads its libraries from
  `TSC_TS_LIB_DIR`; the script gives it the directory tsrs embeds its own from (TypeScript 7.1.0-beta's),
  which is what makes the two report the same diagnostics on the compiler project and playwright.
- **`TSC_TS_CACHE=0` in every measured run.** Upstream's tsc-ts keeps a record of a project's runs
  (`~/Library/Caches/tsc-ts`) and a later run may adopt a configuration the record's samples show faster: a
  measurement must not depend on the runs before it, nor leave records behind.

## The patches

Against `8c3ea91`. Each changes how fast the compiler runs under garnet and nothing it reports, and starts
with the reason and the measurement. The working copy is a branch of the checkout in a worktree
(`git -C build/tsc-ts worktree add -b garnet-up build/tsc-ts-up-garnet 8c3ea91`): one commit a change, built
with the worktree as the checkout and `TSAOT_TSC_TS_PATCHES=0`; a commit becomes a patch as its message
followed by `git diff <commit>~1 <commit> -- packages/tsc-ts/src`.

| patch | what |
|---|---|
| `0001-workers-started-together` | the parse threads, then the checker threads, are made unstarted and started at once (one fork of the caller, `docs/fork_workers_design.md`) |
| `0002-fixed-ranges-with-help` | a check starts on the fixed ranges, a checker whose range is empty taking the end of another's; a round of the shared queue ends at its first instantiation limit instead of at its end (below). The number of checkers is decided as upstream decides it, and under Node a check is upstream's |
| `0003-parse-in-a-scope` | a parse thread reads, parses, binds and grammar-checks a file inside a scope of the host's (garnet's arena, `docs/arena_design.md`: kept untraced, published when it ends, so a file's publish walks no tree); what the work makes for itself on first use and keeps between files is forgotten with the scope |
| `0004-shared-statements` | the statements of a container of 200,000 characters or more (a file, a top-level function's body) are taken from a cursor in shared memory by the file's checker and by the checkers that have no file left; the file is clean or checked again whole. Not in an incremental program, a build or a watch, nor where the checkers share results |
| `0005-host-file-calls` | the host's own file calls where it has them (a text, a path's kind, a directory's entries sorted with its links resolved, its cache shared by the threads of one compile, directories read ahead for the config's patterns), and for one compile of the command line a file's existence answered from its directory's cached entries where no file system could answer otherwise (below) |
| `0006-enum-members` | two enum members of different values are unrelated under every relation, answered before the rules for simple types (from tsrs; the compiler project -0.92% of one thread's instructions) |
| `0007-type-of-symbol-cached` | `getTypeOfSymbol` asks for the symbol's cached type before it tells the symbol's kind (from tsrs; -0.1 to -0.25%) |
| `0008-name-lookup-kinds` | a name's lookup steps over the ancestors of the 310 kinds at which it does nothing (from the earlier base's `0016`; -0.3 to -0.7%) |
| `0009-parse-hand-out` | the first chunks out (the libraries, then the large root files) go to the parse thread that was started first, and while the config's patterns are matched nothing is queued behind the largest file of 1 MB or more: its thread is left out, as one with a large library is (the compiler project's default run -2 to -3%: nothing waits behind `checker.ts`; below) |
| `0010-type-argument-caches` | interns borrowed type arguments on a miss, delays the first reference map allocation and reuses cleared mapper caches by depth |
| `0011-pending-members` | compares packed member states while computing them, caches a single symbol inline and allocates branch lists only when needed |
| `0012-declaration-reads` | reads declarations by position in two syntax checks that cannot change the list |
| `0013-keyword-lookup` | looks up a keyword candidate with the scanner's hash and verifies the text, and copies short parser lists directly |
| `0014-checker-indexes` | shares file positions and the initial merged-symbol map, copying that map when a worker first writes to it |
| `0015-single-mapper` | passes a single source and target directly to the simple mapper constructor at three fixed-arity calls |
| `0016-lazy-type-lists` | builds index type lists on demand, reuses scratch lists on conditional type cache hits and creates short instantiations directly |
| `0017-link-pages` | appends values to a checker's compact pages and looks them up by byte position, and allocates dense pages at their final size |
| `0018-merged-symbol-index` | shares lookup pages for merged symbols across checkers until the first local merge |

### `0002`: a program with an instantiation limit is checked once

Upstream checks on a shared queue and, when a checker made an instantiation-limit hit (TS2589, TS5114,
TS5115: where one is reported depends on what its checker resolved before), checks the whole program again
on the fixed ranges, whose assignment is a function of the program, and reports that round. vue and zod
have such a limit: every run checked them twice.

- A round of the queue now ends at the first hit (the checker posts it when it makes it, the main thread
  ends the threads and starts the fixed ranges): what it would still check is not reported.
- And the check starts on the fixed ranges themselves, with help: every checker checks its own range in
  order, and one whose range is empty takes the end of another's (by the plan's costs, as the queue's
  ranges are taken). A word of the schedule says how far the round is the fixed ranges' own: while no
  checker has taken another's files, a hit only stops that from then on, and the round is the one the
  fixed ranges would have made, reported as it is. A hit after a checker took another's files ends the
  round as on the queue.
- `TSC_TS_CHECK_HELPED=0` checks on the queue as upstream does, `TSC_TS_LIMIT_END=0` lets a round with a hit
  run to its end, `TSC_TS_CHECK_DYNAMIC=0` is the fixed ranges alone as before; `TSC_TS_CHECK_HELPED=taken`
  starts the round as if a checker had taken another's files (a test of the second round).

### `0005`: what a directory's entries may answer

A directory read for the config's patterns knows its files, and module resolution asks for thousands of
paths in it, most of them absent (`x.ts`, `x.tsx`, `x.d.ts`, `x/package.json`, ...). Answering those from
the entries is most of what the patch saves on the main thread, and it is the system's answer only where
the entries are the whole truth about a name. As first written a listing answered for every name, and the
gates of the time (the five projects, the corpus) had no tree in which that is wrong. It is wrong for:

- **A name the system finds under another spelling.** APFS and HFS+ fold case and normal form, so
  `import "./Foo"` finds `foo.ts` (and is reported for its casing, TS1149) and an NFC name finds the NFD
  file: the listing said TS2307. Now a name is absent by the listing only if it is plain ASCII (no `~` of a
  short name, no `:`, wildcard, backslash or control character, no period or space at its end), every
  listed name of its kind is ASCII (U+212A is `K` to a normalizing file system), and none differs from it
  only in its letters' case. Everything else is asked of the system.
- **A directory that cannot be read** lists nothing and can still be entered: an empty listing answers
  nothing.
- **What the compiler itself makes.** A build's later project imports what an earlier one wrote into a
  directory that was listed before (`tsc -b a b` with `b` importing `../a/dist/index`): only the file system
  of one compile of the command line answers from entries (`new CachedFileSystem(inner, true)`), which
  writes nothing before its files are resolved. A build, a watch and the API's hosts ask the system.
- And the host's calls stand inside the `try` that held the `node:fs` call (a path with a null byte
  throws from both: `"files": ["a\u0000.ts"]` was an uncaught TypeError), its cache answers `readFileUtf8`
  and `realpath` only where asked with `cached` (never `node:fs`: the record of a project's runs is read,
  written and read again), and a directory with a name that is not UTF-8 is left to `node:fs`, whose
  decoder its order follows.

### What a review found in `0001` to `0004` (Session 372 (7))

The four passed the corpus and the five projects four ways. A reviewer that had not written them, told to
find where "nothing the compiler reports changes" is false, broke them in an hour, three ways with status 0
and nothing printed for a program with an error. What each was, and what it is now:

- **`0004`, a global diagnostic of a shared container** (an incremental program, a build, a watch report the
  global diagnostics found while a file is checked as the file's: a helper's is not the file's checker's).
  A module of 240 K characters with a generator and `lib: ["es5"]`: TS2318 was not reported. No board there
  now, nor where the checkers share results or resolve the library roots first (`forbidden`: a checker that
  took another's results for a file's declarations does not check that file).
- **`0004`, a helper that dies** has taken statements it never checked, and its diagnostics come with its
  result: the file was "clean". A round in which a thread failed checks every file with a board whole, and
  the board's own word (a checker found a diagnostic in the file) is read as well as the results'.
- **`0001`, a worker the system has no process for** (garnet's `Worker.startTogether`: the starter forks the
  workers) ended as an exit with code 1 and no 'error': tsc-ts waits for a message or an 'error', and the
  compile ended with status 0 and nothing printed, or waited for good; a message to that worker ended the
  parent with SIGPIPE. Upstream, one fork at a time, throws. Now such a worker is an 'error' (the main
  thread parses and checks its files), a batch whose starter or whose pipes the system refuses is started
  one worker at a time, and a message to a worker that is gone is dropped (`tests/worker_start_gate.sh`).
- **`0002`, the number of checkers** was decided from the fixed ranges' plan where upstream decides it from
  the queue's: a program bound by one library had 8 checkers where upstream has 10. And no checker retired
  at the memory limit, and Node ran the new schedule too. All three as upstream now.
- **`0003`, a scanner made inside a file's scope** (the one that finds a diagnostic's range, made on first
  use and kept) was frozen with the scope, and the parse thread ended at the next file's error: a project
  with an error in every file lost five of nine parse threads. The reports were the same, the files parsed
  on the main thread.

One difference stays, and is upstream's own: a program in which the fixed ranges make an instantiation
limit that some assignment of the queue does not is reported with the limit here, and by upstream in the
runs whose queue made one.

### What three reviews found in `0009` (Session 373)

Upstream queues chunks on the threads ahead of the main thread, on the thread with the fewest, and three
small files ended up behind `checker.ts` (3 MB, 45 ms on its thread): the last files the program waited for.
Three rules for "not behind a large file", the first two wrong for programs no gate had, the third in its
count of threads:

- **Every thread with a large file left out** (256 K and more, as upstream leaves out a thread with a large
  library). A reviewer that had not written it found the project in half an hour: eight root files just over
  that size, on nine threads. Eight threads were left out and the ninth took every chunk queued ahead: 36 of
  44 files while the config's patterns were matched (the parse 2.5 times as long), 142 of 152 before an
  incremental program's build info was read (3 times, and the thread's region filled: the thread died and
  its files were parsed on the main thread, with a line on stderr).
- **A thread's load counted in bytes**, the chunk going to the thread with the least. The same reviewer:
  bytes say how long a file takes only within one kind of file (measured on a thread, a megabyte is 1.5 ms
  of one string literal, 6 ms of documented typings, 14 ms of `checker.ts`, 21 ms of dense statements).
  Eight modules of one 4 MB literal each, and the ninth thread took every chunk again (2.7 times).
- **Now: upstream's spread by chunk count, with one thread left out**: the one with the largest file of
  1 MB or more, while the patterns are matched (not before a build info is read: the main thread may be away
  for longer than any file takes), and only where four or more threads can take chunks. The others take
  what it would have taken, a third more each at most, whatever the files are. (As first written the four
  were threads alive: on four threads of which two load `lib.dom.d.ts` and `lib.webworker.d.ts`, the
  literal's thread was left out as well and the fourth took every chunk, 76 ms against 48. The third review.) On the two shapes above the parse ends
  where upstream's does (33 against 32 ms, 80 against 81; the literals 30 against 29); on the literals as an
  incremental program, where the eight threads without the left-out one's share have 144 files queued, 93
  against 83 ms.

The reports were the same in all of it. `scripts/tsc_ts_threads_same.py` has the shapes (`large_roots`,
`literal_roots`, each plain and as an incremental program built twice, on nine parse threads;
`literal_four_threads`: the busiest parse thread's chunks of several files against an even share over the
threads that can take them, and the files parsed on the main thread): the first rule differs in all five,
the second in one, the third as first written in one, as it is in none.

Not the patch's, found on the way and left: a parse thread's region is 512 MB (`TSAOT_SHARED_REGION_MB`),
which about 10 MB of dense declarations on one thread fill (upstream's sources unpatched reach it with
`TSC_TS_PARSE_THREADS=1` on the second shape); the thread then ends and the main thread parses its files,
with the runtime's line on stderr. And the main thread's write of a chunk to a thread whose pipe is full
waits for that thread (some 32 chunks of 16 names queued ahead on one thread).

### Cache ownership and sharing in `0010` through `0015`

A checker owns the scratch lists it recycles. The intern table copies a borrowed list only on a miss.
An empty borrowed list produces a fresh empty array without entering the table. Equal hashes still
require equal types at every position. A reference promoted to a map is still found if the next one
has the same hash. Run
`node scripts/tsc_ts_cache_test.cjs build/up/source` to force these collisions in the patched classes.

The program publishes the main checker's file index along with its snapshot of merged symbols.
Only workers of this program can use it. Through `0017`, each checker builds its own id bitmap.
The first local merge detaches the worker's symbol map, and disposing a checker leaves the published
map intact. File assignments, instantiation counts, limit handling and diagnostic order stay as in
`0009`. In addition to the corpus, run the checker fixtures and the worker failure cases below.

For a fresh literal immediately passed to a free function, Garnet can follow a length test and inline
a read of its length or one of its initialized elements. The existing escape analysis determines
whether the temporary array can disappear. After building the exporter and release analyzer, run
`bash tests/literal_projection_gate.sh` to check both the optimized and the retained calls.
The mapper factory also constructs an object, so `0015` uses its singleton branch explicitly.

### Temporary arrays and checker tables in `0016` and `0017`

A conditional instantiation borrows an empty array from the same checker pool as an object
instantiation. On a hit, it clears and releases the array. On a miss, the new mapper and the cache
keep it. A second optimization applies when a small function returns an existing iterable or a fresh
singleton to a typed `for...of`. The analyzer inlines the producer only at an immediate iteration
with a private source and counter. The singleton path passes the element directly. Other paths
keep the iterable conversion and read the length each time. The regression checks cover early
returns, getters, a growing array, nested loops and callers that retain the list.

The checker accesses compact link tables only by id. Each touched page stores 256 positions, one
byte per id. A byte encodes the index plus one modulo 256. The value zero can only refer to an
entry when all 256 slots are occupied. Deleting a non-last value moves the last value into its
place and updates its position before clearing the removed slot. This trades extra space per page
for fewer shifts and cheaper reads. The table stays private to one checker. Run
`node scripts/tsc_ts_cache_test.cjs build/up/source` to compare full and partially filled pages
against a Map, including deletion, replacement and clear.

### Merged symbols in `0018`

The checker that merges global declarations publishes a `LinkTable<Symbol>` and the highest
merged id with the program. Each worker can now resolve an id directly without traversing the
ordered map to build a bitmap. An id of zero or one above the maximum needs no lookup. Within
the range, a missing page or slot means the original symbol is still the answer.

The ordered map is still needed for snapshots and for undo when the main checker borrows
the default library state. A local merge updates that map first. The first such write rebuilds
a private index from the updated map, even for the checker that published the original index.
Disposal clears only private tables. The cache test above checks writes by the publisher and a
worker, sibling lookups and library undo. The `merged_symbol_lookup.ts` fixture exercises these
lookups on merged declarations and on incorrect uses that should still produce diagnostics.

### Measurements for the complete change through `0015`

The baseline is Garnet `fa4912d` with patches through `0009`. The new build includes the runtime
and analyzer changes and all six patches. Both use upstream `8c3ea91`, the flags above and the libraries
embedded in tsrs 7.1.0-beta.tsrs3. All four binaries run without PGO on an Apple M5 with ten cores.
The table gives the median process wall time in ms after one warm-up per project and binary. Each of
the 24 orders of the four binaries runs once, rotating the starting project. The commands use the projects
in `scripts/tsc_ts_vs_tsrs.py` with `--noEmit --pretty false --incremental false` and `TSC_TS_CACHE=0`.
Both Garnet columns use default parallelism. The last column is a separate comparison of the median
instruction counts on one thread from five alternating runs of `scripts/tsc_ts_ab.py`.

| Project | Baseline (ms) | New (ms) | Wall change | tsrs (ms) | tsrs --fast (ms) | Instructions (1 thread) |
|---|---:|---:|---:|---:|---:|---:|
| Compiler | 198.0 | 195.2 | -1.44% | 167.4 | 147.7 | -0.87% |
| Vue | 301.1 | 303.1 | +0.68% | 225.7 | 143.7 | -0.73% |
| Hono | 99.5 | 99.3 | -0.21% | 70.3 | 53.2 | -0.44% |
| Zod | 515.2 | 505.3 | -1.92% | 380.2 | 227.9 | -2.05% |
| Playwright | 323.3 | 315.8 | -2.34% | 243.9 | 163.6 | -0.85% |

The geometric mean of the five wall time ratios is 0.9895 against the baseline, 1.306 against tsrs
and 1.860 against `tsrs --fast`. Small changes are within the run-to-run spread on this shared machine.
Zod improved in 21 of the 24 paired runs. Median peak RSS on one thread fell from 538 to 516 MiB
for Vue and rose from 1061 to 1078 MiB for Zod.

Exit codes and output bytes matched between the two Garnet builds in all 120 pairs. With the different
TypeScript versions and checker counts, tsrs output matched Garnet on Compiler and Playwright, and
also on Zod with `--fast`. Vue and Hono reported different diagnostics in both tsrs modes.

### Measurements for the second set of changes

This run includes the original `fa4912d` build, the build through `0015`, and the build with
`0016`, `0017` and singleton loop inlining. The machine, compiler flags and libraries are the same
as above. Each of the five binaries ran 30 times per project after one warm-up. The orders balance
positions and adjacent pairs in groups of ten. Times are medians in ms. The two rightmost columns
compare the latest build with the one through `0015` on one thread. Instructions come from five
alternating runs. Array counts come from a separate run per build and include only allocations
with an array site recorded by the compiler. Internal buffers and untracked arrays are excluded.

| Project | Baseline | Through 0015 | Through 0017 | tsrs | tsrs --fast | Instructions | Tracked arrays |
|---|---:|---:|---:|---:|---:|---:|---:|
| Compiler | 227.6 | 222.6 | 221.5 | 201.6 | 186.1 | -1.37% | -8.0% |
| Vue | 356.3 | 352.7 | 349.8 | 281.3 | 163.9 | -1.13% | -26.2% |
| Hono | 109.9 | 108.7 | 115.6 | 84.3 | 59.6 | -0.95% | -18.7% |
| Zod | 599.0 | 585.4 | 581.3 | 451.7 | 284.3 | -0.86% | -14.1% |
| Playwright | 361.6 | 354.3 | 354.8 | 292.3 | 184.5 | -0.69% | -11.0% |

The geometric mean of the latest build's instruction counts fell 1.00% against the previous build
and 2.01% against the original baseline. The wall time ratios were 1.0084 and 0.9910 respectively.
Hono's median rose 6.30% against the previous build. The three Garnet builds produced identical
output and exit codes in all 150 comparisons. As above, differences in diagnostics limit direct
comparisons with tsrs.

We repeated Hono separately using the previous build, the list changes alone, the list changes
with loop inlining, and the full candidate. All 24 orders ran three times. Their medians were
119.2, 120.3, 119.6 and 117.7 ms. A separate test ran just the previous and current builds back to back with
balanced order for 40 pairs per project. The geometric mean time ratio was 0.9795. Hono's ratio
was 0.9971. All exit codes and output bytes agreed across the Garnet builds in both tests. The
geometric mean of the five median within-pair time ratios was 0.9903. The two wall time
comparisons disagree on the direction of the change, so the overall speedup is uncertain.

### Merged symbols and collection costs through `0018`

This comparison starts at the second build through `0017`, with the same upstream, flags,
libraries and machine as above. Single-thread counts are medians of six alternating runs.
For parallel instruction counts, four builds ran in rotation, once in each position, with
`TSC_TS_CHECK_DYNAMIC=0`. The checker column adds up the ten checker processes. The total
includes the parent and the nine parse workers. Worker instruction counts are rounded to
millions in `TSAOT_FORK_TRACE`. Timing used the default scheduler with tracing off. Each
project ran in 40 pairs, with each build going first in 20 pairs. Times are medians in ms.

| Project | Instructions (1 thread) | Checker instructions | Total instructions | Through 0017 | Through 0018 | Wall change | Faster pairs |
|---|---:|---:|---:|---:|---:|---:|---:|
| Compiler | -0.61% | -1.37% | -1.04% | 188.1 | 190.6 | +1.30% | 20/40 |
| Vue | -0.97% | -1.56% | -1.39% | 308.1 | 304.0 | -1.33% | 25/40 |
| Hono | -1.41% | -2.48% | -1.97% | 97.7 | 96.5 | -1.28% | 26/40 |
| Zod | -1.59% | -3.15% | -2.39% | 497.5 | 492.0 | -1.10% | 31/40 |
| Playwright | -1.42% | -3.34% | -1.87% | 313.2 | 311.0 | -0.68% | 24/40 |

Linking the runtime changes alone into the previous build saved 2.19% of checker instructions
by geometric mean. Sharing the symbol index and testing the upper bound saved another 0.20%.
The bound alone added 0.05% of instructions relative to sharing without that test. The overall
reduction was 2.38% in checker processes, 1.73% across processes and 1.20% on one thread.

With separate counters and fixed assignments, the ten Zod checkers made 82,760 fewer cursor
calls and copied 169,722 Map entries without allocating pairs. Initial Map insertion-order
buffer allocations fell from 105,946 to zero. On one thread Playwright cleared a Map with
one or two entries 76,443 times. The new clear path zeroed 95,865 hash slots in those calls,
down from 48,648,640. See `docs/map_cursor_forof_design.md` for the runtime invariants.

The geometric mean of median wall times fell 0.62% and the geometric mean of median
within-pair ratios fell 1.50%. A separate run used all 24 permutations of both Garnet builds,
tsrs and `tsrs --fast`. The current build took 0.981 times as long as the preceding build,
1.250 times as long as tsrs and 1.802 times as long as `tsrs --fast`. Compiler was slower
in both comparisons. The two Garnet builds agreed on output bytes and exit status in all
320 pairs. Both tsrs modes agreed with Garnet on Compiler and Playwright. Fast mode also
agreed on 23 of 24 Zod runs. Different diagnostics and TypeScript versions limit comparisons.

### Not applied: the flow memo (`attic/`, Session 373)

A frame of the flow analysis kept by flow node and identifier, as tsrs keeps it: the compiler project -4.8%
of one thread's instructions. It passed the five projects, the corpus, the threads' cases and its own
verification of every answer, and a reviewer then wrote six programs of twenty lines in which the compiler
reports something else with it (a `finally` that takes a type an answered frame did not leave in
`flowTypeCache`, a loop, an instantiation count that was not reset). `attic/README.md` has the patch, the
cases and what an exact form needs. The lesson for the gates: a memo's own verification walks what it
checks, and so cannot see what an answered walk fails to leave behind; and projects do not have the shapes.

## Checking a patch

A patch must leave every output as it was:
- `scripts/tsc_ts_up_same.sh <upstream's build> <the patched build> [KEY=VALUE ...]`: the five projects, on
  the fixed ranges, as a check starts, with four checkers and on one thread: what is printed, and the exit
  status; and the counts of one thread's check (files, lines, identifiers, symbols, types, instantiations):
  a change that skips or adds a type moves them, and every later id, before it moves a diagnostic.
- `scripts/tsc_ts_corpus_diff.py <upstream's build> <the patched build> --root <TypeScript>/tests/cases
  --dirs compiler,conformance` with `TSC_TS_LIB_DIR` and `TSC_TS_CACHE=0`, on one thread and with
  `--checkers 2`: TypeScript's own test cases (12,444 of them, four to five minutes a mode). And the same
  build against itself with `--env-b TSC_TS_SHARE_STATEMENTS=1` for a patch that changes who checks what,
  and `--root benchmarks/tsc_ts_native/tests/cases --dirs checker` for one that keeps something read off
  a type's members.
- `scripts/tsc_ts_threads_same.py <upstream's build> <the patched build> --lib <libraries>`: what the review
  above broke the patches with, each made fresh: a huge module whose statements are shared, in an
  incremental program and in a build; the same with a checker killed while they are shared; a project with
  an error in every file (the files parsed on the main thread are counted); a program bound by one library
  (the `Checkers:` line); and each with workers that cannot be forked (`TSAOT_WORKER_FORK_FAIL`), where the
  patched build must print what upstream prints undisturbed. For a patch that changes how the threads
  start, end or share. The build before the corrections differs in 7 of its 21 runs.
- `scripts/tsc_ts_fs_same.py <upstream's build> <the patched build> --lib <libraries>`: 24 small trees that
  differ in their file system only (an import in another case or normal form, names that are not plain, a
  null byte in an import, in `files` and in `include`, a directory entered and not read, links to a file, a
  directory, nothing and around, the order of the root files, packages and type roots, three builds whose
  later project imports what an earlier one wrote), each with the default threads and on one, for a patch
  that touches a file call (a name that is not UTF-8 is skipped where the file system refuses it, as APFS
  does). The projects and the corpus are ordinary trees: they passed `0005` as first written, which this
  reports in 20 of its 43 runs.
