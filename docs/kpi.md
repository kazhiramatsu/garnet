# The KPIs: what says that Garnet is getting better, on every push

Each number here is taken on GitHub's runners, by two suites of the hosted run (`linux-kpi` and `linux-kpi-tsc` of
`scripts/ci_suites.tsv`), and judged against the numbers `main` has (`benchmarks/kpi/linux-arm64.tsv`). A push that makes one
worse than its limit is red. The table is in the job's summary, the raw numbers in its artifact for 90 days.

## What can be judged on a runner

A runner is a virtual machine with neighbours: a time taken there says nothing. A count does. On `ubuntu-24.04-arm`, `perf`
counts the instructions a process executes: three runs of a program in one job give the same count to about 0.01%, two jobs
to about 0.3% for the smallest programs (what is in the environment is work at a program's start) and 0.02% for tsc-ts. (The
macOS and the x86-64 runners count none.) So instructions, memory, sizes and numbers of programs are judged, and the time appears once,
as a ratio to Node's on the same machine in the same minute, which is reported and never judged.

An instruction count is not a time: a change can keep the count and lose cycles to the caches or to the branches. What is
about that is still measured as cycles and wall time on a quiet machine (`docs/agent_workflow.md`).

## The numbers

| KPI | metric | limit | where it should go |
|---|---|---|---|
| **Silent wrong values.** Programs that type-check, hold a value their type does not have, and get another value than V8's without a word (`tests/lying_types`, `tests/open_cases`) | `lies.silent` | may not rise | 0 |
| **Wrong benchmarks.** Not built, or with another output | `bench.wrong` | 0 | 0 |
| **Speed of the generated code.** Instructions of each program of `benchmarks/manifest.tsv` | `bench.*` | 2% each | down |
| the same, all together (geometric mean of the ratios to `main`) | `bench.all` | 0.5% | down |
| **Speed of a real program.** tsc-ts checking the TypeScript compiler, one thread, without a profile | `tsc.instructions` | 1% | down |
| **Memory of a real program.** The same run's largest resident size | `tsc.memory` | 3% | down |
| **A real program is right.** What tsc-ts answers wrongly: of the TypeScript compiler, whose types are right, and of a file with one wrong line | `tsc.wrong` | 0 | 0 |
| **What every program pays.** An empty program's instructions, memory and size | `hello.*` | 2% (memory 5%) | down |
| **Size of a real program** | `tsc.size` | 2% | down |
| Time over Node's, each without its process's start: the median of the kernels Node needs its own start's time for or longer and of those garnet is slower at, and how many garnet is slower at (the job's log names each) | `node.time_ratio`, `node.slower` | reported | down |

Two numbers more are not in the table because a suite is red without them: every conformance fixture agrees with V8 on
macOS/arm64, Linux/arm64 and Linux/x86-64 (the `conf` suites), and every gate that runs on macOS runs on Linux.

## When a number is worse

- **It is a fault**: mend it, as any red suite.
- **It is the price of something worth more** (a wrong value made right, a check that was missing): put the new value into
  `benchmarks/kpi/linux-arm64.tsv` in the same commit, and say in its message what was bought and what it costs.
- **It is better by more than the limit**: the table says so. Put the new value in as well, or the gain can be lost unseen.

The values come from the artifacts of the run, never from a development machine:
`scripts/kpi.sh baseline linux-kpi/kpi.tsv linux-kpi-tsc/kpi.tsv > benchmarks/kpi/linux-arm64.tsv`. A count belongs to a compiler: the baseline's
first line names the one it was made with, and when the runner's image brings another, sizes and instructions are reported and not judged
until a baseline of the new one is in (`lies.*`, `bench.wrong`, `tsc.wrong` and memory are judged all the same).
