# Type-checking real projects: garnet, scriptc, Node.js, tsgo and tsrs

The measurement behind the README's "Performance", whole: every table, the conditions and how to repeat it.

The benchmark is a TypeScript compiler written in TypeScript: [tsc-ts](https://github.com/vercel-labs/tsc-ts),
Vercel Labs' port of TypeScript 7, about 12 MB of TypeScript in 271 files. The task is to type-check five real
projects (`tsc -p <project> --noEmit`): the TypeScript 6.0.3 compiler (`src/compiler`), Vue, Hono, Zod and
Playwright. The columns:

- **Garnet**: tsc-ts from [kazhiramatsu/tsc-ts](https://github.com/kazhiramatsu/tsc-ts) (branch `garnet`),
  compiled by Garnet: upstream with 44 changes that make tsc-ts faster without changing what it reports, several
  of them ported from tsrs.
- **Garnet, scriptc and Node.js on upstream**: one program, upstream tsc-ts (`8c3ea91`) as it is, run three ways:
  compiled by Garnet, compiled by [scriptc](https://scriptc.dev) 0.5.1 (the TypeScript-to-native compiler tsc-ts
  is written for), and run as JavaScript on Node.js 25.2.1.
- **tsgo**: Microsoft's TypeScript 7 in Go, at the commit tsc-ts ports (7.1.1-rc).
- **tsrs**: tsrs 7.1.0-beta.tsrs3, a Rust port of TypeScript 7, built without profile-guided optimization.

Median wall time in milliseconds, lower is better, the fastest of each row in bold.

**One thread** (`--singleThreaded`):

| Project | Garnet | Garnet, upstream | scriptc, upstream | Node.js, upstream | tsgo | tsrs |
|---|---:|---:|---:|---:|---:|---:|
| TypeScript compiler | 351 | 427 | 448 | 2,146 | 501 | **308** |
| Vue | 531 | 710 | 724 | 2,997 | 830 | **484** |
| Hono | 126 | 150 | 144 | 949 | 151 | **104** |
| Zod | 787 | 1,040 | 1,036 | 4,176 | 1,162 | **763** |
| Playwright | 565 | 685 | 695 | 2,978 | 766 | **478** |

**Four checkers** (`--checkers 4`, tsgo's and tsrs's default):

| Project | Garnet | Garnet, upstream | scriptc, upstream | Node.js, upstream | tsgo | tsrs |
|---|---:|---:|---:|---:|---:|---:|
| TypeScript compiler | **119** | 169 | 184 | 2,383 | 253 | 144 |
| Vue | **188** | 439 | 488 | 5,920 | 376 | 192 |
| Hono | **49** | 64 | 66 | 1,227 | 99 | 60 |
| Zod | **263** | 598 | 698 | 7,679 | 521 | 315 |
| Playwright | **190** | 224 | 240 | 3,477 | 365 | 199 |

**Each as it starts**, with no options. On this machine tsc-ts starts ten checkers and nine parse threads where its
runtime shares the program between threads (Garnet's and scriptc's builds) and one checker on Node.js; tsgo and
tsrs start four checkers.

| Project | Garnet | Garnet, upstream | scriptc, upstream | Node.js, upstream | tsgo | tsrs |
|---|---:|---:|---:|---:|---:|---:|
| TypeScript compiler | **100** | 180 | 196 | 2,147 | 250 | 142 |
| Vue | **152** | 328 | 358 | 3,012 | 376 | 188 |
| Hono | **49** | 63 | 64 | 948 | 98 | 60 |
| Zod | **225** | 496 | 586 | 4,175 | 528 | 301 |
| Playwright | **151** | 192 | 201 | 3,002 | 358 | 192 |

What the numbers say:

- **The same program on Node.js** takes 4.0–6.3× Garnet's time on one thread, and 8.4–15.7× as each starts. With
  four checkers Node.js is slower than with one.
- **scriptc**, compiling the same program, takes 0.96–1.05× Garnet's time on one thread, 1.03–1.17× with four
  checkers and 1.02–1.18× as each starts. On macOS scriptc optimizes with a profile committed to tsc-ts that
  matches 39% of the program's functions (scriptc collects profiles on Linux only).
- **tsgo** takes 1.20–1.56× the time of Garnet's build of the fork on one thread, 1.9–2.1× with four checkers and
  2.0–2.5× as each starts.
- **tsrs** is the fastest on one thread, at 0.82–0.97× Garnet's time; it takes 1.03–1.22× Garnet's time with four
  checkers and 1.23–1.43× as each starts. Garnet's build without a profile is slower than tsrs on one thread
  (tsrs at 0.74–0.85× its time) and faster as each starts (1.12–1.25×).
- **Memory**: Garnet's builds use the most memory of the native compilers, 1.7–2.4× tsrs's and 1.7–1.9× scriptc's
  peak on one thread, and less than Node.js (table below; with several checkers more, 1.4 GB on Zod as each starts).

Peak resident memory on one thread, MiB:

| Project | Garnet | Garnet, upstream | scriptc, upstream | Node.js, upstream | tsgo | tsrs |
|---|---:|---:|---:|---:|---:|---:|
| TypeScript compiler | 292 | 309 | 166 | 564 | 235 | 120 |
| Vue | 392 | 427 | 225 | 704 | 377 | 195 |
| Hono | 166 | 174 | 92 | 429 | 131 | 85 |
| Zod | 779 | 837 | 484 | 1,305 | 737 | 453 |
| Playwright | 516 | 568 | 316 | 881 | 473 | 260 |

**Startup.** A program that prints `hello`: the Garnet executable starts and exits in 2.7 ms; Node.js 25.2.1 takes
38 ms for the JavaScript file and 57 ms for the TypeScript file (`node hello.ts`). Medians of 51 runs,
`scripts/compare_startup.py`.

**Conditions.** Measured on December 19, 2026 on an Apple M5 (4 performance and 6 efficiency cores, 32 GB) running
macOS 26.5.1, with other applications open (a one-minute load average of 1.5 to 2.7 as the runs began). Each number
is the median of 11 rounds after a warm-up round; a round runs every tool on every project once, in a shuffled
order, each run a new process with `--noEmit --incremental false --pretty false` and, for tsc-ts,
`TSC_TS_CACHE=0`. The tsc-ts builds read the library files tsrs embeds (TypeScript 7.1.0-beta's), tsgo its own.
Garnet was at commit `13f9d53`; its profile-guided builds were trained on the TypeScript compiler project, which
the tables measure too. The projects: TypeScript 6.0.3's `src/compiler` (78 files), vuejs/core `4ab865a`,
honojs/hono `8dcd52b`, colinhacks/zod `2bf7b06` and microsoft/playwright `ec31a7b`. Every run's numbers are in
[`benchmarks/results/typecheck-2026-12-19.json`](../benchmarks/results/typecheck-2026-12-19.json).

**Diagnostics.** Every tool reports what Garnet's build reports, except: tsrs reports one more error on Vue and two
more on Hono; tsgo reports four fewer on Zod (two TS5115 and two TS2344, which tsc-ts reports on every runtime, and
tsrs too). On Zod, tsc-ts and tsrs report 36 errors with several checkers and 35 on one thread.

<details>
<summary>Reproducing the measurements</summary>

The five projects need their dependencies installed. The Vue and Hono runs use a `tsconfig.bench-noemit.json` in
the project's root that extends its `tsconfig.json` (Vue) or `tsconfig.build.json` (Hono) with `"composite":
false, "incremental": false, "noEmit": true, "declarationMap": false, "sourceMap": false`.

```bash
# the TypeScript compiler project, where the scripts expect it
git clone --branch v6.0.3 --depth 1 https://github.com/microsoft/TypeScript.git build/typescript_603/source
(cd build/typescript_603/source && npm ci)

# tsc-ts: the fork for Garnet's build, upstream for the other three (each with `npm ci`)
git clone https://github.com/kazhiramatsu/tsc-ts.git build/tsc-ts-fork      # at the commit fork.pin names
git -C build/tsc-ts-fork worktree add --detach "$PWD/build/tsc-ts-up" 8c3ea9120920323977d3d05b3d428344f48e2687
(cd build/tsc-ts-up && npm ci && cd packages/tsc-ts && npm run build && npm run build:native)

# Garnet's builds (TSC_TS_LIB_DIR: a directory with lib.es5.d.ts, read by the training runs)
export TSC_TS_LIB_DIR=<lib dir>
TSAOT_TSC_TS_ENTRY="$PWD/benchmarks/tsc_ts_native/upstream" TSAOT_PGO=train \
  scripts/build_tsc_ts_native.sh build/tsc-ts-fork build/garnet-fork
python3 scripts/tsc_ts_upstream_entry.py build/upstream-entry
TSAOT_TSC_TS_ENTRY="$PWD/build/upstream-entry" TSAOT_THREADS=1 TSAOT_TSC_TS_PATCHES=0 TSAOT_PGO=train \
  scripts/build_tsc_ts_native.sh build/tsc-ts-up build/garnet-up

# tsgo: TypeScript 7 at the commit tsc-ts ports (upstream.json), then in its tsc/ directory
#   GOWORK=off go build -o <tsgo> ./cmd/tsc

python3 scripts/compare_typecheck.py --rounds 11 --shapes default,one,four \
  --tool garnet=build/garnet-fork/tsc-ts --tool tsgo=<tsgo> --tool tsrs=<tsrs> \
  --tool garnet-up=build/garnet-up/tsc-ts --tool scriptc-up=build/tsc-ts-up/packages/tsc-ts/dist/tsc \
  --tool "node-up=node $PWD/build/tsc-ts-up/packages/tsc-ts/dist/tsc-ts/src/main.js" \
  --tsc-ts garnet,garnet-up,scriptc-up,node-up --tsc-ts-libs <lib dir> \
  --typescript build/typescript_603/source --corpora <the directory of vue, hono, zod and playwright>
```

</details>
