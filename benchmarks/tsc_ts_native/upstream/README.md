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
| `0002-fixed-ranges-with-help` | a check starts on the fixed ranges, a checker whose range is empty taking the end of another's; a round of the shared queue ends at its first instantiation limit instead of at its end (below) |
| `0003-parse-in-a-scope` | a parse thread reads, parses, binds and grammar-checks a file inside a scope of the host's (garnet's arena, `docs/arena_design.md`: kept untraced, published when it ends, so a file's publish walks no tree) |
| `0004-shared-statements` | the statements of a container of 200,000 characters or more (a file, a top-level function's body) are taken from a cursor in shared memory by the file's checker and by the checkers that have no file left; the file is clean or checked again whole |
| `0005-host-file-calls` | the host's own file calls where it has them (a text, a path's kind, a directory's entries sorted with its links resolved, its cache shared by the threads of one compile, directories read ahead for the config's patterns), and a file's existence answered from its directory's cached entries |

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

## Checking a patch

A patch must leave every output as it was:
- `scripts/tsc_ts_up_same.sh <upstream's build> <the patched build> [KEY=VALUE ...]`: the five projects, on
  the fixed ranges, as a check starts, with four checkers and on one thread: what is printed, and the exit
  status.
- `scripts/tsc_ts_corpus_diff.py <upstream's build> <the patched build> --root <TypeScript>/tests/cases
  --checkers 2` with `TSC_TS_LIB_DIR` and `TSC_TS_CACHE=0`: TypeScript's own test cases, for a patch that
  changes who checks what.
