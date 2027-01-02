# The KPIs: what says that Garnet is getting better, on every push

Each number here is taken on GitHub's runners, by three suites of the hosted run (`linux-kpi`, `linux-kpi-tsc` and
`linux-kpi-real` of `scripts/ci_suites.tsv`), and judged against the numbers `main` has (`benchmarks/kpi/linux-arm64.tsv`). A push that makes one
worse than its limit is red. The table is in the job's summary, the raw numbers in its artifact for 90 days.

## What can be judged on a runner

A runner is a virtual machine with neighbours: a time taken there says nothing. A count does. On `ubuntu-24.04-arm` valgrind's
callgrind counts what each function of a program executes, the same count in every run, and `perf` counts a whole process's
instructions, to 0.02% for tsc-ts. (The macOS and the x86-64 runners count none.) So instructions, memory, sizes and numbers of
programs are judged, and the time appears once, as a ratio to Node's on the same machine in the same minute, which is reported and
never judged.

An instruction count is not a time: a change can keep the count and lose cycles to the caches or to the branches. What is
about that is still measured as cycles and wall time on a quiet machine (`docs/agent_workflow.md`).

## The numbers

| KPI | metric | limit | where it should go |
|---|---|---|---|
| **Silent wrong values.** Programs that type-check, hold a value their type does not have, and get another value than V8's without a word (`tests/lying_types`, `tests/open_cases`) | `lies.silent` | may not rise | 0 |
| **Wrong benchmarks.** Not built, or with another output | `bench.wrong` | 0 | 0 |
| **Speed of the generated code.** Instructions of each program of `benchmarks/manifest.tsv`, by its own work | `bench.*` | 1% and 2,000 instructions each | down |
| the same, all together (geometric mean of the ratios to `main`) | `bench.all` | 0.3% | down |
| **Speed of a real program.** tsc-ts checking the TypeScript compiler, one thread, without a profile | `tsc.instructions` | 0.5% | down |
| **Memory of a real program.** The same run's largest resident size | `tsc.memory` | 3% | down |
| **A real program is right.** What tsc-ts answers wrongly: of the TypeScript compiler, whose types are right, and of a file with one wrong line | `tsc.wrong` | 0 | 0 |
| **What every program pays.** An empty program's instructions, memory and size | `hello.*` | 0.5% (memory 5%) | down |
| **Size of a real program** | `tsc.size` | 0.5% | down |
| **Six other real programs.** hono's router, a hono application, vue, zod, rxjs and yaml (`benchmarks/real/pins.tsv`): what running each takes | `real.*.instructions`, `.memory`, `.size` | 0.5%, 5%, 0.5% | down |
| the same: not built, or with another output than Node's | `real.wrong` | 0 | 0 |
| the same: time over Node's | `real.*.time_ratio` | reported | down |
| **What a build takes**, stage by stage, for the empty program, tsc-ts and the six (below) | `build.<program>.<stage>`, `.memory`, `.ir`, `.c` | 1%, 5%, 0.5%, 0.5% | down |
| the same: seconds of each stage and of the whole | `build.*.seconds` | reported | down |
| Time over Node's, each without its process's start: the median of the kernels Node needs its own start's time for or longer and of those garnet is slower at, and how many garnet is slower at (the job's log names each) | `node.time_ratio`, `node.slower` | reported | down |

Two numbers more are not in the table because a suite is red without them: every conformance fixture agrees with V8 on
macOS/arm64, Linux/arm64 and Linux/x86-64 (the `conf` suites), and every gate that runs on macOS runs on Linux.

**A benchmark's own work** is what it executes beyond the empty program. Starting takes 1.7 M instructions, and two thirds of the
benchmarks (the ones that test a feature and are no loop) add less than 50,000 to that: judged by their totals, async generators
whose own work had grown by 18% were +0.5%, within the limit. What the start takes is judged once, in `hello.*`.

## What a build takes

A build is stages that run one after another, and each is counted where it runs (`scripts/lib/stage.sh`, which the driver and the
tsc-ts build call; without `TSAOT_STAGES` it does nothing):

| stage | what it is |
|---|---|
| `export` | TypeScript to IR: TypeScript's own parse and check, and the exporter, in Node |
| `analyze` | IR to C: the whole-program analyses and the emission, in Rust |
| `runtime` | the runtime's own compilation (kept between builds; counted for the empty program only) |
| `compile` | the C compiler over the generated units |
| `link` | the link, which with ThinLTO compiles the units once more |

For each: instructions, which are judged; the largest resident size, judged; the seconds, which are only reported, because a runner
has neighbours. What goes from one stage to the next is judged by its bytes: the IR (`build.*.ir`) and the C (`build.*.c`). A change that
makes the analyzer write 3% more C is seen there, in the same run as the slower `compile` and `link` that come of it.

Node runs the exporter in predictable mode with a fixed GC schedule and fixed seeds (`--predictable --predictable-gc-schedule --hash-seed=1 --random-seed=1`) when it is counted: its
instructions and memory repeat across runners of different speeds. The build of a user is not changed by this.

The phases inside the exporter and the analyzer (`TSAOT_PHASE_TIMINGS=1`) are in the job's log with their milliseconds.

To see where the time of one build goes on a development machine (Linux): `TSAOT_STAGES=<directory> ./garnet program.ts`.

## Which function

A total says that something got worse and not what, and one function that got worse can stand behind another that got better. So
each number that is a sum is kept with its parts (`scripts/kpi_functions.py`, `benchmarks/kpi/linux-arm64.functions.tsv`):

- **bytes** (`hello.size`, `tsc.size`): every function and every named constant of the program by the symbol table, and what has no
  name by its section. The parts are the whole: nothing is left over.
- **instructions** (`hello.instructions`, `tsc.instructions`, every `bench.*`): what each function executed itself, counted by
  callgrind. It counts and does not sample. A benchmark's functions stand without what the empty program has of them.
- **a build** (`build.*.export`, `build.*.analyze`): the exporter by Node's sampling profiler, what TypeScript's own code took put to
  the exporter's function that asked for it, and the analyzer by samples of its instructions. These two are estimates: a function is named
  from 0.2% of its stage on, and a difference below 1% of the stage is not told as one that hides.

Under the table of the KPIs the job's summary has, for a number that passed its limit in either direction, the functions that made
the difference, largest first; and **for a number within its limit, every function in it that got worse by more than 0.2% of the
whole**. That second list fails nothing (a function that the C compiler now puts into its caller moves its instructions there, and is
no regression). It is where a regression that something else made up for is seen.

The first number that it explained: tsc-ts executed 2.5 times the instructions after a change of twenty files, about which every
correctness suite was content. The table began with `prop_find`, `ts_ordinary_has_instance` and `ts_instanceof_dyn`, none of which
tsc-ts had executed before: a text `"hasInstance"` in it had taken `instanceof` off its fast path.

The numbers that the order of the program gives (`fn_1234_name`, the string table) are left out of the names.
What is smaller than about 1/10,000 of its whole stands in one row.

Two measurements can be compared anywhere: `scripts/kpi_functions.py compare WAS.functions.tsv NOW.functions.tsv`, the files of two
runs' artifacts.

## When a number is worse

- **It is a fault**: mend it, as any red suite.
- **It is the price of something worth more** (a wrong value made right, a check that was missing): put the new value into
  `benchmarks/kpi/linux-arm64.tsv` in the same commit, and say in its message what was bought and what it costs.
- **It is better by more than the limit**: the table says so. Put the new value in as well, or the gain can be lost unseen.

The values come from the artifacts of the run, never from a development machine:
`scripts/kpi.sh baseline linux-kpi/kpi.tsv linux-kpi-tsc/kpi.tsv linux-kpi-real/kpi.tsv > benchmarks/kpi/linux-arm64.tsv`, and the
functions with `scripts/kpi.sh baseline-functions` and the same three `kpi.functions.tsv` into `benchmarks/kpi/linux-arm64.functions.tsv`. A count belongs to a compiler: the baseline's
first line names the one it was made with, and when the runner's image brings another, sizes and instructions are reported and not judged
until a baseline of the new one is in (`lies.*`, `bench.wrong`, `tsc.wrong` and memory are judged all the same).
