# tsc-ts as upstream has it now, under garnet

Since Session 372 the tuning uses vercel-labs/tsc-ts `8c3ea91` (version 0.2.0, TypeScript 7.1.1-rc).
The comparison binary is tsrs 7.1.0-beta.tsrs3. See Session 372 in `docs/TODO.md`. The benchmark's
earlier base, `c002e8e` (7.0.2) with the twenty patches of `../patches`, stays as it is for reference.

This directory is the garnet entry for those sources (`garnet/`, `tsconfig.json`) and the changes to them
(`patches/`), which `scripts/build_tsc_ts_native.sh` takes with `TSAOT_TSC_TS_ENTRY`:

    git -C build/tsc-ts fetch origin
    git -C build/tsc-ts worktree add --detach "$PWD/build/tsc-ts-up" 8c3ea91
    export TSAOT_TSC_TS_ENTRY="$PWD/benchmarks/tsc_ts_native/upstream"
    TSAOT_PGO=off scripts/build_tsc_ts_native.sh build/tsc-ts-up build/up-plain

On Apple Silicon this entry defaults to OS threads with per-thread isolates. Set
`TSAOT_THREADS=0` to use fork. On other platforms the default remains fork and
`TSAOT_THREADS=1` selects OS threads. The historical entry keeps its own defaults.
Use a fresh output directory for each build. `TSAOT_TSC_TS_PATCHES=0` applies no patch, but this entry
handles the `check-wait` threads of the series and does not type-check against upstream's sources alone: for those,
`python3 scripts/tsc_ts_upstream_entry.py <dir>` writes the entry without them, and the build takes
`TSAOT_TSC_TS_ENTRY=<dir> TSAOT_THREADS=1 TSAOT_TSC_TS_PATCHES=0` (a copy of the entry gets fork workers unless
`TSAOT_THREADS=1` asks for the threads).

For the default profile-guided build, first set `TSC_TS_LIB_DIR` to the directory containing
`lib.es5.d.ts` and prepare [the TypeScript compiler workload](../../../README.md#performance) ("Reproducing the measurements"). Run the following
in the same shell.

    TSAOT_PGO=train scripts/build_tsc_ts_native.sh build/tsc-ts-up build/up-pgo
    xcrun llvm-profdata show build/up-pgo/default.pgo

On macOS, check that the profile has functions and nonzero execution counts. Training runs an emit and
a single-threaded `--fast --noEmit` check of the compiler. The generating executable flushes LLVM's
profile on exit. The optimized executable retains the quick exit path.

The entry calls upstream's `runEntry` with garnet's workers: parse threads are shared workers, a checker gets
a young budget its run fits in, the threads of a kind are started together (`Worker.startTogether`), and a
parse thread works on a file in an arena (`garnet:arena`). `@scriptc/experimental`'s `LifetimeRegion` is a
pass-through (the API server's), `Int32` a number.

## Measuring

- **Compare both builds to tsrs without PGO** using the same libraries. Set `TSRS` to the tsrs executable
  and `TSC_TS_LIB_DIR` to the exact directory tsrs embeds. The benchmark needs macOS `/usr/bin/time -l`.

      python3 scripts/tsc_ts_vs_tsrs.py --tsrs "$TSRS" --lib "$TSC_TS_LIB_DIR" \
        --tsc-ts plain=build/up-plain/tsc-ts --tsc-ts pgo=build/up-pgo/tsc-ts \
        --fast --shape 'every core' --rounds 21 --json build/up-fast.json

  Omit `--shape` for the one-thread and four-checker comparisons too. Add `--static plain` to
  measure fixed ranges, or `--tsc-rs /path/to/tsc-rs` for the Rust compiler using `TSRS_FAST`.
  Its single-threaded checker ignores that preset. Each timed sample is a new process. The report
  includes exit codes, hashes of stdout and stderr, and a separate comparison of diagnostic headers.
  Matching library versions alone does not guarantee equivalent diagnostics. Counts and peak RSS
  come from separate runs so printing extended diagnostics does not inflate the wall times.
  Use `--shuffle-seed 19` to shuffle the order within rounds reproducibly. The JSON records
  positions, the median of paired time ratios, and the number of rounds faster than tsrs.
  Each variant's `p95_ms` is the nearest-rank 95th percentile of its timed samples, including
  any retries. For fewer than 20 samples this is the maximum.
- **`TSC_TS_CACHE=0` in every measured run.** Upstream's tsc-ts keeps a record of a project's runs
  (`~/Library/Caches/tsc-ts`) and a later run may adopt a configuration the record's samples show faster: a
  measurement must not depend on the runs before it, nor leave records behind.

## The fork

Since Session 374 the patched tsc-ts is also a repository: [kazhiramatsu/tsc-ts](https://github.com/kazhiramatsu/tsc-ts),
a fork of vercel-labs/tsc-ts whose branch `garnet` is the base revision and one commit for each patch below, in
order, with the patch's message. `fork.pin` names the fork's commit (and the base). A checkout at that commit is
built as it is: `build_tsc_ts_native.sh` sees the pinned commit, applies no patch and records the commit.

    git clone https://github.com/kazhiramatsu/tsc-ts build/tsc-ts-fork   # (once; then fetch and check out the pin)
    TSAOT_TSC_TS_ENTRY="$PWD/benchmarks/tsc_ts_native/upstream" TSAOT_PGO=off \
      scripts/build_tsc_ts_native.sh build/tsc-ts-fork build/up-fork

- While the patches here stay, they and the fork are one program: a new change is a commit on the fork's `garnet`
  and a patch here with its message, and the pin moves to the commit. `scripts/tsc_ts_fork_check.sh` applies the
  patches to the base as the build does and compares the result with the pinned commit.
- A newer upstream is a rebase of `garnet` onto it, whose conflicts git shows (a first rebase onto upstream's main
  three commits past `8c3ea91` stopped at one, in `checker-members.ts`), then the measurements, then the pin.
- A pull request to upstream is a branch from upstream's main with one change that helps there too, measured under
  Node: what fits any runtime (`0043`, `0044`), not what fits garnet (the arenas, the host's file calls, the workers).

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

### Not applied: the flow memo (`attic/`, Session 373)

A frame of the flow analysis kept by flow node and identifier, as tsrs keeps it: the compiler project -4.8%
of one thread's instructions. It passed the five projects, the corpus, the threads' cases and its own
verification of every answer, and a reviewer then wrote six programs of twenty lines in which the compiler
reports something else with it (a `finally` that takes a type an answered frame did not leave in
`flowTypeCache`, a loop, an instantiation count that was not reset). `attic/README.md` has the patch, the
cases and what an exact form needs. The lesson for the gates: a memo's own verification walks what it
checks, and so cannot see what an answered walk fails to leave behind; and projects do not have the shapes.

### `0041` Faster parallel checks and recovery of diagnostics

The automatic `--fast` plan groups small directory subtrees using sorted path prefixes,
estimates check work from syntax and imports, and lets an idle checker take a file from
another range's tail. The estimate counts JSX attribute lists like call argument lists.
A donor has at most one helper on ordinary 4–15 checker pools.
The first file in each range stays with its owner. This lets each checker measure
its own generic types even if a different thread starts first.
On small projects with more than four checkers and fewer than 250 files to check,
the planner also keeps some wrappers on their original checker. A file that imports
a much larger module or a re-export can force another checker to repeat the full
cost of resolving that dependency. This rule applies to whole-file schedules only.
The file budget includes a final partial group of 24 files. A pinned checker count keeps
the ordinary fixed-range assignment and order. The automatic plan can place a recursive
instantiation on a different checker, so compare depth-limit diagnostics at the actual
width in use. Use `TSC_TS_CHECK_DYNAMIC=0` to disable transfers and
`TSC_TS_FAST_LOCALITY=0` to select the ordinary planner.

When checking declarations in a one-shot `--fast --noEmit` run, the automatic
planner can divide a generated external declaration module between checkers.
It must have at least 500,000 UTF-16 code units, at least 40% of a checker's
estimated load, and only declarations at the top level. The default library
stays whole. The owner keeps the first range and other checkers start the
remaining ranges alongside their heavy files. Each range ends at a statement
boundary. If any range reports a diagnostic, a new checker checks the entire
file before applying comment directives. A limit in a split round triggers a
fixed-range retry. Set `TSC_TS_RANGES=0` to compare against whole files.

Directory prefetch also respects subtree exclusions such as
`generated.v1/**/*` when the directory itself matches an include pattern.
The regular walk still decides which files to include, including explicit
entries in `files`.

After an instantiation limit, a checker continues its own range in order and
stops taking files. In the automatic plan, a transfer between two other
checkers no longer forces a second pass. Once multiple checkers reach limits,
helpers can take only the light files at the end of a range. A helper that
hits a limit still triggers a fixed-range retry. The cutoff uses half the mean
placement weight of files with weighted syntax. Small, syntactically dense
files whose cold dependencies outweigh the file also stay with their owners.
Pinned ranges and shared statements keep whole-program recovery after a transfer.

Checker caches are private except for variance results for published binder symbols.
The shared table distinguishes reusable answers from measurements kept only for
comparison. For invariant or independent parameters, both the original measurement
and its reuse must be at the top level of a variance calculation.
For a cycle of distinct generics, reuse requires covariance with structural fallback
throughout the cycle. Conflicting answers force a fixed-range retry with independent
checkers. `TSC_TS_SHARED_VARIANCES=0` disables both sharing and conflict detection.
To diagnose order-sensitive programs, compare against `TSC_TS_CHECK_DYNAMIC=0`
at the same checker count.

Ambiguous star exports are resolved in program order before reporting. Each
star records the end of its contributions so only ambiguous names need a list
of duplicate declarations. Deferring a declaration's members still uses the
parser's grammar to collect syntax errors and dependencies. For wide generic props
the checker compares matches in target order, retaining required-property diagnostics.

The OS-thread runtime collects each private heap on its owning worker. Published
graphs survive local collections. Reassigning a cell block clears the previous
worker's allocation bits before the new owner uses it, even when that worker
exited without a final collection. `TSAOT_GC_TRACE=1` logs per-worker budgets and
young and full pauses to stderr on a common clock. The pause times can overlap.
Keep tracing off when timing the process. The one-shot, single-threaded
`--fast --noEmit` checker can expand its young generation after parsing, with limits
based on resident memory, available memory and a 768 MiB ceiling. The larger budget
can increase peak RSS. This adjustment leaves the workers and the full collection
trigger alone.

Each of three limits can trigger a young collection. `TSAOT_GC_NURSERY_BYTES`
sets the byte limit. Above 16 MiB the implicit cell limit scales at one cell per
64 bytes, so 256 MiB allows 4,194,304 cells. `TSAOT_GC_YOUNG_THRESHOLD` sets
the exact cell limit and leaves automatic worker byte budgets in effect.
`TSAOT_GC_PAYLOAD_BUDGET_BYTES` separately limits allocations for backing buffers.
When multiple limits are reached, the trace records the first one tested.
A collection without an exhausted limit is marked `limit=none`.

    python3 tests/tsc_ts_fast.py build/up-pgo/tsc-ts --gc

To compare GC budgets, label the same executable twice. Each `--nursery-mib` setting
applies only to its label. `--gc-trace` takes one extra untimed sample per tsc-ts
variant. The JSON includes the budget changes, young and full collection counts,
counts by limit, peak concurrent collections, longest pause and sum across workers. Overlapping
pauses make the sum unsuitable as a measure of elapsed time. A missing trace
is recorded as `null`.

Use `--checker-trace 5` to collect five additional untimed runs of each parallel
tsc-ts variant. Inspect `checker_traces` in the JSON for each round's worker times,
files, statement ranges, and any retry due to an instantiation limit or a variance
conflict. An interrupted round can be missing some workers. These traces run
separately from `--gc-trace` and cannot identify which timed sample retried.
On Garnet, `TSAOT_CPUS` overrides the reported processor count. It does not pin
workers to cores or change tsrs's processor count.

    python3 scripts/tsc_ts_vs_tsrs.py --tsrs "$TSRS" --lib "$TSC_TS_LIB_DIR" \
      --tsc-ts auto=build/up-pgo/tsc-ts --tsc-ts small=build/up-pgo/tsc-ts \
      --nursery-mib small=16 --gc-trace --checker-trace 5 --shuffle-seed 19 --rounds 21 \
      --fast --shape 'every core' --json build/up-gc.json

For a separate check on larger programs, select `--projects effect,next,vscode`. The paths
are the `tsconfig.bench-noemit.json` files in `effect.noindex/packages/effect` and
`next.js/packages/next`, and `vscode/src/tsconfig.bench-stable.json`, under `BENCH` in the
script. VS Code can require several GiB per invocation. The default suite remains the five
projects above. Allow for differences in diagnostics between compiler versions.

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
  The five root scheduling cases still compare diagnostics, exits, worker failures and main-thread
  parsing with ES2022. Each also repeats the same roots with ES5 and its two decorator libraries
  queued at startup, keeping the large DOM and worker libraries in the four-thread case. This isolates
  root scheduling from batches of short library references discovered late. The candidate must stay
  within 1.5 times an even share of multi-file chunks plus one, even if the oracle exceeds that limit.
- `scripts/tsc_ts_fs_same.py <upstream's build> <the patched build> --lib <libraries>`: 24 small trees that
  differ in their file system only (an import in another case or normal form, names that are not plain, a
  null byte in an import, in `files` and in `include`, a directory entered and not read, links to a file, a
  directory, nothing and around, the order of the root files, packages and type roots, three builds whose
  later project imports what an earlier one wrote), each with the default threads and on one, for a patch
  that touches a file call (a name that is not UTF-8 is skipped where the file system refuses it, as APFS
  does). The projects and the corpus are ordinary trees: they passed `0005` as first written, which this
  reports in 20 of its 43 runs.

### `0042` A clustered link table keeps the pages of its last two lookups

`ClusteredLinkTable` and `ClusteredIntLinkTable` find a page of ids through a map from the page index and kept the
page of the last lookup. An emit's lookups alternate between the file's ids and the ids the emit synthesizes, far
above them, so the kept page missed at every switch and the map was asked, a number key's hash probe, mostly for a
page that does not exist: `ClusteredLinkTable.pageOf` was 2% of the compiler project's samples (Session 374). The
tables keep the pages of their last two lookups. The compiler project, one thread, the OS-thread build:
-0.37% of its instructions and -1.0% of its cycles (with the collector kept out, -0.5% and -1.5%); its outputs the
same in 25 of 25 comparisons. (A build from a copy of this entry is a fork build: `build_tsc_ts_native.sh` asks
for the threads for this directory only, and the fork build runs some 1.5% fewer instructions on one thread.)

### `0043` Line starts of a CRLF text are found by a search

`computeLineStarts` searched for LF in a text without CR, LS and PS and walked any other text a character at a time.
A text whose every CR is the first half of a CRLF has its lines start after the LFs as well: the same search, after
one for CRs. The TypeScript compiler project's 78 sources are CRLF texts, so every one was walked (computeLineStarts
was 1.1% of its samples). The compiler project, one thread: -1.4% of its instructions; its cycles moved little (the
walk had a high rate of instructions a cycle).

### `0044` The alias-reference walk keeps the ancestors an identifier is asked about

`isUnresolvedIdentifier` walked the parents of every identifier the alias-reference walk marks, up to its file,
for the innermost meta property, decorator, `for..in`/`for..of`, computed property name and heritage clause: the
file's depth for each of its identifiers (`AliasReferences.mark` was 1.2% of the compiler project's samples, most of
it this walk). The walk descends from the file, so it keeps those five as it goes and restores them on its way back.
The compiler project, one thread: -0.8% of its instructions and of its cycles; outputs the same in 25 of 25.


### `0045` The scanners' copies of a text go back to the thread's pool

A scanner reads a copy of its text's UTF-16 code units (a `Uint16Array`), and natively a dropped copy is never freed
where nothing is collected: in a parse thread's arena, and in a checker that runs inside its young budget (Session
374 (5)). Every scanner made for a large text copied it again (`checker.ts`, 3.1 M characters: 6 MB a copy): the
thread's pool kept buffers of 256 K units at most, so each file past that size was a new copy; the grammar checker's
scanner (one per file with a regular expression literal) and the range scanner of a diagnostic's span never gave
theirs back; `setText` made a copy it could not reuse; and the lazy JSDoc parser took a new zeroed buffer at each
file. The pool now keeps the largest buffer it is given, those scanners give theirs back when their file is done,
`setText` takes and keeps the pool's buffer, and an on-demand buffer is pooled once what `loadUnits` copied into it
is zeroed again (the scanner reads the zeros where it copied nothing as the end of the text). Peak resident memory
(`scripts/compare_typecheck.py`, nine rounds): the compiler project 296 -> 278 MB on one thread, 465 -> 435 MB with
four checkers, 542 -> 525 MB as it starts; Hono and Vue 1-10 MB less (no text of theirs is that large). One thread's
instructions and cycles the same (-0.04%, -0.3%), wall times within the noise; outputs the same in 25 of 25.

### `0046` One checker that skips declaration files leaves their `@see` and `@link` comments unparsed

The JSDoc comments of a declaration file that hold `@see` or `@link` are parsed for one reader, the check of that
file, and under `skipLibCheck` (or `skipDefaultLibCheck`) there is none: parsing them was some 2% of one thread's
cycles. Two things see that they were not parsed. Several checkers share out the files by their node counts, as tsgo
does, and `--diagnostics` / `--extendedDiagnostics` print the program's identifier count, so those runs still parse
them. For these `utf8Length` loops over a token's units before it asks `Buffer.byteLength`, a runtime call for every
JSDoc token that was about half of that parse. One thread (compiler, Vue, Playwright): instructions -2.7 to -2.9%,
cycles -1.5 to -1.9%; outputs the same in 25 of 25.

### `0047` The parser looks ahead by the next character

What follows a token was asked by scanning it and rewinding: for every member of an interface or a type literal,
every keyword type, every type that begins with an identifier, every statement. `peekNextCharacter` answers most of
these from the character after the token, and says "unknown" where it cannot (a comment, a conflict marker, an
escape, a character outside ASCII), where the scan still decides. Whatever the scanner comes to skip beside white
space has to be unknown to it as well. One thread: instructions -0.3% on the compiler project and Vue, -0.9% on
Playwright. TypeScript's own 12,400 compiler and conformance cases print the same diagnostics, JavaScript and
declarations, 4,962 syntax errors among them.

### `0048` The binder lists what the checker walked each file twice to find

The checker walked the whole tree of a file once for the identifiers assigned to (narrowing asks whether a variable
is reassigned) and once for the scopes that declare what may be unused: 1.3% of one thread's cycles. The binder
visits all of these nodes, so it lists them on the source file (`assignmentTargets`, by position, and
`unusedIdentifierScopes`; a declaration file lists no scope). A new form of assignment, or a new declaration whose
unused names are reported, has to be listed there: neither pass finds it by itself any more. A build that kept both
walks beside the lists and compared them at each use found no difference on TypeScript's own cases (with strict and
unused-name errors on, in batches and one by one) nor on seven projects. One thread: instructions -1.0% on the
compiler project, -0.8% on Vue, -0.3% on Playwright.

### `0049` A relation's result is found by a word of tags

The checker keeps the result of every relation it decides (`Relation`, relations.ts), on Vue 540,000 of them behind
1.4 million lookups. The table was probed one slot after another, and the number of slots a lookup visits is nothing a
processor can predict: 0.6 mispredicted branches an operation in a simulation of Vue's lookups. Now four slots share a
word of four one-byte tags, tested by one comparison: 0.17 an operation. Keeping the results of one source together
was simulated too and is far worse: a few sources have most of the results. A lookup ends at the first group with a
free slot, so `delete` frees a slot only where the group has another free one; elsewhere the slot stays taken by no
key until the table grows. One thread: cycles -2.6% on Vue, the compiler project and Playwright within 1%; with the
profile -3.1%, -1.0% and -0.6%.

### `0050` The scanner gives its large scratch memory back

The pool's copy of a text's code units (`0045`) stayed resident for the rest of the compile: 6 MB after `checker.ts`,
and 3 MB of the on-demand one. The copy of a text of 512 K units or more has its pages given back to the system once
the text is scanned (`zeroPages`, a call of garnet's host; under Node the pool keeps them). A literal with escapes is
appended to one buffer of code units and made a string at its end, where `+=` made two strings an escape (Effect's
sources have literals of three and two million characters). The buffer and the identifier table are the thread's,
made with the module: what a parse thread makes inside a file's arena is frozen with the file. One thread's peak
footprint: the compiler project 272 -> 264 MB, Effect 741 -> 722 MB; outputs the same in 25 of 25.

### `0051` The binder and the checker use their temporaries again

Nothing is collected before a compile ends, so its garbage counts as its memory: 41 of the 191 MB of cells the
compiler project allocates on one thread, 174 of Effect's 562 MB, counted by a heap snapshot at the end of the run.
The places that made most of it keep their objects for the next use, or need none: the inferences and contexts of
generic calls (with fewer, smaller fields: `InferenceInfo` 72 -> 48 bytes), the state of a call's resolution, the
lists of matched types, the finders of type parameter references, the pair a promise's type came back in, branch
labels that join no paths, and the texts flow analysis keyed its caches by (numbers now, `flow-keys.ts`). An
inference shares its candidate lists with its clones until one of them changes its own: a candidate is added by
`addCandidate` or `addContraCandidate` only. One thread's peak footprint: the compiler project 264 -> 255 MB, Vue
420 -> 407 MB, Effect 722 -> 694 MB; instructions -0.8% over five projects; outputs and instantiation counts the
same, on TypeScript's own cases too.
