# Garnet

[![ci](https://github.com/kazhiramatsu/garnet/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kazhiramatsu/garnet/actions/workflows/ci.yml)

Garnet compiles TypeScript ahead of time into native executables. It type-checks your program with the official
TypeScript compiler, optimizes the whole program with its types, and builds one standalone executable through C.
The executable runs without Node.js or any other JavaScript engine.

## Why Garnet

A JavaScript engine receives TypeScript with its types stripped, and spends the program's run rediscovering what
the types already said. Garnet uses them before the program runs, across the whole program at once.

- **TypeScript as you write it.** Garnet compiles the language, not a subset to port your code to: classes,
  closures, generics, async functions and generators, `Proxy`, dynamic property access, ES modules. Where it can
  prove what a value is, it compiles a direct path; where it cannot, the code keeps JavaScript's full semantics.
- **Fast where the types allow.** Numbers stay unboxed, method calls go straight to their target, and short-lived
  objects never reach the heap. Compiled by Garnet, tsc-ts, a TypeScript compiler written in TypeScript,
  type-checks real projects 4–6× as fast as the same code on Node.js on one thread, and 8–16× as fast as each
  starts ([Performance](#performance)).
- **One file to ship.** The result is a single executable: nothing to install on the target machine and no JIT
  warm-up. A program that prints `hello` starts and exits in 2.7 ms, where Node.js takes 38 ms.
- **Node.js's behaviour.** Nearly a thousand test programs, and workloads over the sources of Hono, Vue, Zod, RxJS
  and yaml, are compiled and compared with Node.js on every push. A difference is a bug, unless it is one of the
  few [known differences](#known-differences-from-nodejs).
- **Loud, not wrong.** A type error, or a construct Garnet does not implement yet, stops the build and names the
  file and line. Garnet refuses rather than guesses.
- **The APIs real programs use.** Node.js modules such as `fs`, `path`, `process`, `child_process`,
  `worker_threads`, streams and `crypto`, and Web APIs such as `fetch`, `Request`/`Response`, streams and Web
  Crypto digests, written in TypeScript and compiled with your program.

Garnet is experimental. It is developed on macOS on Apple Silicon and tested there and on Linux (Ubuntu 24.04, arm64
and x86-64).

## Quick start

### 1. Install

You need Node.js with npm, Rust with Cargo, a C compiler (Clang or GCC, as `cc` and `gcc`; on macOS the Xcode
Command Line Tools provide both) and Bash. On Linux take Clang: builds in units (`--units`) and with a profile need it and lld, and
`bash scripts/ci_linux_setup.sh` installs what the tests use on Ubuntu (it makes `cc` and `gcc` Clang in `/usr/local/bin`; then
set `TSAOT_CC="clang -O2"`).

```bash
git clone https://github.com/kazhiramatsu/garnet.git
cd garnet
bash scripts/setup.sh        # the front end's npm packages and build, the Rust analyzer, the runtime
export PATH="$PWD:$PATH"     # puts the `garnet` command on this shell's PATH
```

To keep it, add the checkout's absolute path to `PATH` in your shell's profile. Do not copy the `garnet` script
elsewhere: it finds its tools next to itself.

### 2. Compile a program

```ts
// fib.ts
function fib(n: number): number {
  return n < 2 ? n : fib(n - 1) + fib(n - 2);
}

console.log(`fib(32) = ${fib(32)}`);
```

```bash
garnet fib.ts     # writes fib.c and the executable ./fib, printing a few lines of build information
./fib             # fib(32) = 2178309
```

A program starts at its top-level statements, as an ES module does.

### 3. Compile your project

Pass the entry file. Garnet follows its imports and compiles every module it reaches into one executable, the
packages under `node_modules` that ship TypeScript sources included. Give it your tsconfig so that it sees your
compiler options:

```bash
garnet -p tsconfig.json -o build/app.c src/main.ts    # writes build/app.c and build/app
./build/app
```

With `"strict": true` in the tsconfig Garnet turns on its strongest optimizations, such as specializing generic
code for the types it is used with. Without `-p` it type-checks with `strictNullChecks` and the ES2020 library.

| Command | What it does |
|---|---|
| `garnet main.ts` | writes `main.c` and the executable `main` |
| `garnet -o build/app.c main.ts` | writes `build/app.c` and `build/app` |
| `garnet -p tsconfig.json main.ts` | uses your project's compiler options |
| `garnet --pgo-train '"$TSAOT_PGO_BIN" input.txt' main.ts` | runs the program once to record a profile, then builds with it |
| `garnet --units main.ts` | builds a large program's C as parallel units, with a cache |
| `garnet --untyped main.ts` | ignores the types: slower, and accepts programs with type errors |
| `garnet --help` | every option and environment variable |

**Profile-guided builds.** `--pgo-train` builds an instrumented executable, runs the quoted command with
`$TSAOT_PGO_BIN` set to it, writes `default.pgo` (and `default.regexps`, the regular expressions the run built)
next to the entry file, and builds again with them. Every later build of that entry applies the profile on its
own: commit the file to share it, or pass `--pgo off` to ignore it. Train on the work the program really does. A
profile made Garnet's builds in [Performance](#performance) 8–18% faster. Profile-guided builds need Clang and
`llvm-profdata` (on macOS, the Xcode Command Line Tools).

## Performance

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
[`benchmarks/results/typecheck-2026-12-19.json`](benchmarks/results/typecheck-2026-12-19.json).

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

## What works today

- **Language.** Nearly all of modern TypeScript and JavaScript: classes with inheritance, accessors, static
  members and `#private` fields; generics; enums and namespaces; destructuring and spread; async functions,
  generators and async generators; BigInt; `using` and `await using`; `Proxy`, `Reflect` and symbols; ES modules
  with import cycles, top-level `await`, JSON modules and dynamic `import()` of the program's own modules.
- **Standard library.** String, Array, Map, Set (with `union` and the other set methods), WeakMap, WeakSet,
  WeakRef, FinalizationRegistry, Math, Number, Object, JSON, RegExp (Garnet's own engine, with named groups and the
  `u` and `v` modes), Date, Promise, typed arrays, ArrayBuffer, SharedArrayBuffer, DataView, Atomics, TextEncoder
  and TextDecoder, and `structuredClone`. Math's `exp`, `log`, `sin`, `pow` and the others are V8's algorithms, so
  their results agree with Node.js to the last bit.
- **Node.js modules.** `assert`, `async_hooks` (`AsyncLocalStorage`), `buffer`, `child_process`, `crypto` (hashes,
  HMAC, PBKDF2, random values), `events`, `fs` and `fs/promises`, `os`, `path`, `perf_hooks`, `process`,
  `querystring`, `readline`, `stream`, `string_decoder`, `timers`, `tty`, `url`, `util` and `worker_threads` (a
  worker is a forked process, or an OS thread with its own heap in a program built with `TSAOT_THREADS=1`).
- **Web APIs.** `fetch` (through libcurl), `Request`, `Response`, `Headers`, `FormData`, `URL`, `URLSearchParams`,
  `AbortController`, `Blob`, readable, writable and transform streams, `CompressionStream` and
  `DecompressionStream` (gzip and deflate), `crypto.getRandomValues`, `crypto.randomUUID`, and `crypto.subtle`'s
  digests and HMAC.
- **Garnet's own modules.** `garnet:json` parses JSON into a TypeScript type, checking it on the way;
  `garnet:ndarray` is n-dimensional numeric arrays; `garnet:metal` runs Metal compute kernels on the GPU;
  `garnet:llama` runs llama-architecture language models from GGUF files.

Not supported yet, and rejected at compile time with the file and line: decorators, `accessor` class fields,
CommonJS (`import x = require(...)`, `export =`), packages published only as JavaScript, and the Node.js modules
not listed above (`http`, `net`, `zlib`, ...). `eval` and `new Function` throw an `EvalError`: a compiled program
has no interpreter. `Intl` and the browser globals (`document`, `localStorage`, `EventTarget`) are declared by
TypeScript's library but not provided, so a program that uses them compiles and then stops with a
`ReferenceError`. `localeCompare()` and a number's `toLocaleString()` work without a locale or options.

### Known differences from Node.js

Garnet trusts the types it was given. Where a value does not match its type, which TypeScript lets through an
`any`, a cast or an index signature, a compiled program can read another value than Node.js does:

- a property read by name through an index signature (`d.missing` with `d: Record<string, number>`) gives `NaN`
  where Node.js gives `undefined` (`d["missing"]`, or `noUncheckedIndexedAccess` in the tsconfig, gives
  `undefined`);
- a `number` field read before its first assignment, or a `number` parameter given no argument through an `any`
  call, reads `0`; an `any` that holds a non-number, assigned to a `number` variable, reads `NaN`.

`--untyped` removes these, at a cost in speed. Garnet also never calls a FinalizationRegistry's callback (a WeakRef
holds its target), and `Function.prototype.toString` gives `[native code]` for every function. The complete list,
with the rarer cases, is in [CLAUDE.md](CLAUDE.md#known-remaining-items-low-priority-intentionally-deferred).

## When something goes wrong

- **`Refusing to compile ill-typed input`**: the TypeScript errors printed above it stop the build. Fix them, or
  build with `--untyped`.
- **`UNSUPPORTED construct(s)`**: each entry names a construct Garnet does not implement yet, with its file, line
  and column.
- **`import from a non-bundled module`**: the import names a package published as JavaScript, or CommonJS.
- **`ReferenceError: ... is not defined` when the program runs**: the program uses a global that TypeScript
  declares but Garnet does not provide (above).
- **Linking fails only when the program uses `fetch`**: install the libcurl development package.

## Developing Garnet

```text
your .ts files → exporter/  TypeScript's checker, lowering to IR
               → analyzer/  whole-program analysis and optimization, C emission (Rust)
               → cc         compiles the C and links it with runtime/ → one native executable
```

`lib/node/` and `lib/garnet/` are the Node.js and Garnet modules, written in TypeScript and compiled with each
program. Every push runs the whole test set on GitHub's macOS and Linux runners: the unit tests, conformance against Node.js
in several build profiles, the bundler and syntax suites, the real projects, the OS-thread workers and the garbage
collector's stress run. The same run judges the [KPIs](docs/kpi.md): instructions, memory, sizes and silent wrong values
against those of `main`. Before a push, `bash scripts/gate.sh local` builds the tools and runs a smoke test and the
benchmark budgets on your machine (about a minute). [`docs/agent_workflow.md`](docs/agent_workflow.md) is the
contributor's handbook and [`docs/TODO.md`](docs/TODO.md) the progress log.

Garnet used to be called tsaot, which is why the environment variables (`TSAOT_*`), the Rust binary and some
internal names still use that name.

## License

[MIT](LICENSE)
