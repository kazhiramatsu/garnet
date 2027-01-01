# The heavy gates run on GitHub's runners

Session 373 (18). Until then every gate ran on the development machine: the milestone set (unit, the
conformance suite in four profiles, bundler, syntax, the real projects, ci, the GC stress) is fifty minutes of
three cores there, a slice's subset twenty, and a set that is expensive is a set that is skipped: `gate.sh
syntax` failed for months without anyone running it, and behind its stale fixtures sat a silent wrong value
(`new.target` in a guarded construction). The correctness gates now run on GitHub's runners at every push, all
of them, in parallel; the development machine keeps what only it can measure.

## Who runs what

| | where | when |
|---|---|---|
| the build, a conformance smoke, the fixtures the change is about, **the benchmark budgets** | local: `scripts/gate.sh local [filter]` | before a push, about a minute |
| the KPIs: instructions of the benchmarks and of tsc-ts, memory, sizes, silent wrong values, six real projects, and what each stage of a build takes (`docs/kpi.md`) | hosted, on Linux: `linux-kpi`, `linux-kpi-tsc`, `linux-kpi-real` | every push |
| what gets among numbers and is none: a table and random programs against Node (`docs/absent_numbers_design.md`, "Checking it") | hosted, on Linux: `linux-nan` | every push |
| cycles, wall times, profiles | local | when the change is about speed and the counts do not say enough |
| unit, ci, conformance (default, strict, units, proof-check, four-byte references), syntax, bundler, the benchmarks' outputs, the real projects, the threads, the GC stress | hosted: `.github/workflows/ci.yml` | every push, about half an hour |

A time is measured on the development machine and nowhere else: a runner is a virtual machine with
neighbours, its times say nothing. A count of instructions is another matter: the Linux arm64 runners give the same one at every
run, so what a push does to the speed of the generated code is judged there (`docs/kpi.md`, since 2026-12-31). So the benchmark budgets (`gate.sh bench`) and every A/B stay local, and the
hosted run checks the benchmarks' outputs only (`TSAOT_NO_BUDGET=1`). A count that got worse is named with the functions it comes
from in the job's summary (`docs/kpi.md`, "Which function"); building both versions to find out is no longer the first step.

## The hosted run

`.github/workflows/ci.yml`, three kinds of job:

- **plan** (a few seconds) decides what runs. A commit that already has a green run runs nothing: main
  fast-forwarded to a branch's tested head, a second branch at the same commit. A run started by hand always
  runs, and never counts as a commit's green run (it may be a part of the suites).
- **build** (about a minute, one job a platform) builds tsaot and the exporter once and hands them to the platform's suites as an artifact.
- **one job per suite** of `scripts/ci_suites.tsv` (name, limit in minutes, command), in parallel, each on a
  fresh runner of the kind its row names. `macos-26` is macOS on arm64 with the Apple clang of the development machine, the platform
  garnet is developed on; the `linux-*` suites are the same gates on Ubuntu 24.04 (arm64, and x86-64 where the row says so) with clang and
  lld, which `scripts/ci_linux_setup.sh` installs. `scripts/gate.sh hosted suites` prints the table.

A push to any branch starts a run, except a branch under `attic/` and a push that changes nothing but
documentation (`docs/**`, `**/*.md`, `LICENSE`). A newer push of a branch cancels the branch's run in progress;
main's runs each finish. A pull request from a fork has a run of its own; one from a branch of the repository is
its push's run.

Node is the version in `.node-version` on both sides: the conformance oracle is that V8, and a fixture that
passes under one Node and fails under another is a difference of oracles, not of garnet. Rust is the runner's
stable (newer than the development machine's, which is the point: a build that a current toolchain refuses is
found here). The runner's `bash` is macOS's 3.2 where the development machine's may be Homebrew's 5: a script
that needs more than 3.2 fails on the runner first, as it would for a user.

## Reading a run

```bash
scripts/gate.sh hosted            # the run that covers HEAD and its jobs (status)
scripts/gate.sh hosted wait       # the same when it has finished; exit status 0 = green; a red run's failed logs
scripts/gate.sh hosted logs       # the failed steps' output again (HOSTED_LOG_LINES=N lines a job, default 120)
scripts/gate.sh hosted rerun      # the failed jobs once more: a runner's failure, not the code's
scripts/gate.sh hosted run gc     # a run by hand of some suites on the current branch as pushed (default: all; `linux`: the linux-* ones)
```

Each takes a commit (default `HEAD`). The run that covers a commit is its own, or its nearest ancestor's when
nothing but documentation changed since: a push of the progress log alone starts no run, and the commit under
it is the one that was tested. `gh` must be logged in; when it holds several accounts the one named like the
repository's owner is used.

A failing job is reproduced with its command from `scripts/ci_suites.tsv`, run in the checkout: the jobs run
the same `scripts/gate.sh` commands a developer does, with nothing of their own.

## The rule

- **Before a push**: `scripts/gate.sh local`, with a filter that names the fixtures of the change
  (`scripts/gate.sh local '^array_fields'`). It builds, runs the smoke and the filter (default and strict) and
  the benchmark budgets. A change about speed adds its A/B.
- **Before main**: the hosted run that covers the commit is green (`scripts/gate.sh hosted wait`). Main is
  fast-forwarded to a commit that was tested; the push to main then runs nothing. With documentation on top of the
  tested commit, push the tested commit to main first and the documentation after it: the plan knows a green run
  by its commit only, and main at the documentation's commit runs every suite again (Session 376).
- A red hosted run is the next thing to fix, before more work lands on top of it. A run that is red for the
  runner's reasons (a download, a cancelled job) is run again with `rerun`, and a test that is red there and
  green here is a finding about the test or about the platform's version: it is investigated, not rerun until
  it passes.
- The local gates all still exist (`scripts/gate.sh conf all`, `unit`, ...): they are how a hosted failure
  is reproduced and how a fix is checked before the next push. They are no longer run as a set.
- **The GC stress is hosted only** (Kaz, 2026-12-13: "GCストレスは重いのでローカルから外せませんか"). It is the
  heaviest gate (every allocation a collection, under ASan too), so `scripts/gate.sh gc` refuses to run on a
  development machine (`TSAOT_GC_STRESS_LOCAL=1` is the way past, for a failure that only reproduces there). A
  change to the collector, to rooting or to a cell's layout is pushed and read from the `gc`, `gc-knobs` and
  `gc-compact` suites; what runs locally for it is the one program that shows the problem, under
  `TSAOT_GC_YOUNG_THRESHOLD=1`, not the fixtures as a set.

## Adding a gate

A gate is a `scripts/gate.sh` command. To run it hosted, add a line to `scripts/ci_suites.tsv` (a suite of its
own when it takes minutes, a word in `misc`'s `each` list when it takes seconds). A gate that needs something
outside the repository says how to fetch it at a pinned version, as `benchmarks/real/fetch.sh` does for the
real projects (`benchmarks/real/pins.tsv`): the runner starts from a clone.

What is not hosted, and why: the benchmark budgets and the A/Bs of times (`linux-kpi` judges the benchmarks by their instruction
counts); tsc-ts's comparisons on five projects (one, the TypeScript compiler, is in `linux-kpi-tsc`, which fetches everything at
pinned versions); test262 (hours, and its own schedule: `scripts/test262/`).

## What a run takes

The run of 7666db5 (2026-12-13, the first green one), on `macos-26` runners of three cores:

| job | time | | job | time |
|---|---|---|---|---|
| plan | 6 s | | conf (default) | 12 min 19 s |
| build | 1 min 23 s | | conf-strict | 11 min 09 s |
| unit | 7 min 42 s | | conf-units | 14 min 58 s |
| ci | 13 min 15 s | | conf-proof | 11 min 35 s |
| misc | 13 min 49 s | | gc (one job then) | 27 min 23 s |

Thirty minutes from the push to the last job, 112 minutes of runner time, none of the development machine's:
there the same set is about fifty minutes of three cores. Five macOS jobs run at a time, so the suites run in
two waves, and which suite starts first is the scheduler's choice: the GC stress, half an hour as one job, was
split into its two halves (`gc`: the focused fixtures at -O2 and under ASan; `gc-knobs`: protect mode, the
string scale, the cell header's knobs) so that no job is the run's length by itself.

With the suites added since (11dc3da, 2026-12-22) the run takes 34 minutes: conf-compact 12 min 05 s and gc-compact
11 min 49 s (the four-byte references), threads 3 min 39 s; the longest job is conf-units, 19 min 01 s.

The first hosted run (fcf9971) failed one fixture of 937 in every profile, `modules/llama_metal_matmul`: a
runner's GPU is a virtual one that compiles the Metal 4 tensor library and refuses to build its pipelines, a
state the fixture's probe did not know (the library's own probe did). Everything else agreed with the
development machine at the first attempt, under the runner's bash 3.2 and a Rust seven releases newer.

## Costs and limits

The repository is public: standard runners are free of charge. The limits that shape the workflow are the
concurrency of macOS jobs (five at a time on the free plan, so the twelve suites run in three waves) and a job's
six hours. An artifact (the built tools) is kept one day.
