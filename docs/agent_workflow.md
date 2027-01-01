# garnet — agent operations guide (build / investigation / debugging / search / testing)

A practical handbook: read it and you'll understand the whole procedure, up to "fixing a single bug in garnet and committing it safely."
Policy and discipline live in [`CLAUDE.md`](../CLAUDE.md); the first-time setup procedure is in [`CLAUDE_CODE_HANDOFF.md`](../CLAUDE_CODE_HANDOFF.md);
the true source of truth for progress is [the end of `docs/TODO.md`](./TODO.md). **Reading the tail of TODO.md first** is where everything starts.

garnet is a TypeScript → C AOT compiler. Pipeline:

```
  in.ts ──(exporter/ = TS)──▶ IR(JSON) ──(analyzer/ = Rust, bin name tsaot)──▶ C ──(cc)──▶ native
                                          └ emit_c.rs does IR→C
  native links runtime/ts_rt.c (shared runtime, unity-includes json_core.c)
```

- `exporter/` … TS→IR. The sole frontend implementation (TypeScript). cell/capture, scope resolution, type-driven annotation.
- `analyzer/` … Rust. **The main implementation**. escape/devirt/sroa/i64 analysis + `emit_c.rs`. The cargo binary name is `tsaot`.
- `analyzer_ts/` … The frozen TS version of the analyzer (**do not modify**). Its roles are ① flagship benchmark ② byte-parity oracle.
- `runtime/ts_rt.c` … NaN-boxing, object model, GC, stdlib. **A primary development target**.

---

## 1. Build

The three artifacts can be built individually (`scripts/setup.sh` builds all of them). You only need to rebuild **the layer you changed**.

```bash
# exporter (when you change exporter.ts. Output is exporter/exporter.js = a gitignored build artifact)
cd exporter && ./node_modules/.bin/tsc exporter.ts class_extract.ts \
  --module commonjs --target es2020 --skipLibCheck --moduleResolution node --esModuleInterop
# analyzer (Rust. When you change emit_c.rs etc.)
cd analyzer && cargo build --release          # → analyzer/target/release/tsaot
# runtime (when you change ts_rt.c. build/rt.o is a shared cache used by many harnesses)
gcc -O2 -c runtime/ts_rt.c -Iruntime -o build/rt.o
```

### The garnet driver (compile one program by hand)

```bash
./garnet foo.ts            # emit foo.c and build the native `foo`
./garnet -o foo.c foo.ts   # specify the output C name (★ -o must always end in .c; the executable is the name with .c removed)
./garnet -c foo.ts         # emit C only (no cc)
./garnet -S foo.ts         # C to stdout
```

Key env vars: `TSAOT_UNTYPED=1` (everything is any = type-driven optimization OFF; correct JS semantics but slow. Essential for validating ill-typed input),
`TSAOT_CC="gcc -O2"` (default `cc -O2`), `TSAOT_ANALYZER=rust|ts|native`, `--rt-stats` (see below), `--profile`.

> ★ **Pitfall**: `./garnet -o out out.ts` (no .c) passes out to ld as an object and fails with "unknown file type".
> Always use `-o out.c` and run `./out`.

---

## 2. The core work loop = V8 differential testing

garnet's discipline is **"compare output against V8 (= node) and fix bugs one at a time."** The established recipe is as follows.

### 2.1 How to build the oracle (node = V8)

garnet emits with `module: ESNext`, so make the oracle **ESM (.mjs) too, to align strict semantics** (don't introduce sloppy-mode differences).

```bash
# the result of running in.ts under V8 (= the expected value)
node -e '
  const ts=require("./exporter/node_modules/typescript"),fs=require("fs");
  const js=ts.transpileModule(fs.readFileSync("in.ts","utf8"),
    {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  fs.writeFileSync("in.mjs",js);'
node in.mjs
```

There's also a ready-made differential harness (source `scripts/difftest.sh` and run `dt "name" 'function main(){...}main();'`).
But **★ sourcing a bash-assuming script from zsh can misfire: a word-splitting difference in `$CC` keeps running the old binary**
(a CLAUDE.md lesson). **Always factor probes out into a bash file and run them with `bash probe.sh`.**

### 2.2 Probe template for bug hunting (differential hunting)

Compare many categories against node in one shot and pick out only the DIFF lines. In a `bash` file:

```bash
#!/usr/bin/env bash
ROOT=$(git rev-parse --show-toplevel); W=/tmp/hunt; mkdir -p "$W"
run(){ echo "$2" > "$W/t.ts"
  node -e 'const ts=require("'"$ROOT"'/exporter/node_modules/typescript"),fs=require("fs");
    fs.writeFileSync("'"$W"'/t.mjs",ts.transpileModule(fs.readFileSync("'"$W"'/t.ts","utf8"),
    {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText);'
  local no=$(node "$W/t.mjs" 2>&1|tr '\n' '|')
  "$ROOT/garnet" -o "$W/t.c" "$W/t.ts" >/dev/null 2>&1 || { printf "%-20s BUILDFAIL\n" "$1"; return; }
  local ao=$("$W/t" 2>&1|tr '\n' '|')
  [ "$no" = "$ao" ] || printf "*** %-16s node=[%s] aot=[%s]\n" "$1" "$no" "$ao"
}
run "toFixed -0" 'console.log((-0).toFixed(2));'
run "ws eq"       'const x:any="\t"; console.log(x==0);'   # any to dodge the type error / TSAOT_UNTYPED=1
# ... line up 40–50 cases
```

Tips for judging:
- **REJECT / BUILDFAIL are mostly non-bugs**: ① ill-typed TS (`0==""`, `[]+{}`, etc. are type errors in strict TS → garnet refuses loudly.
  To exercise the semantics, use `TSAOT_UNTYPED=1`) ② unimplemented stdlib is "UNSUPPORTED" (loud reject = healthy; not a silent miscompile)
  ③ TS lib-target origin (`toSorted` is es2023).
- **Watch out for benign DIFFs**: output differences on exceptions (node prints a verbose ESM stack, garnet one line), the inspect display of `-0`, and the like.
  Check **whether the behavior is the same** (both throw / same number).

---

### 2.3 The differential fuzzers

`scripts/fuzz/run.sh numbers|writes|absent|statements|features|objects <first-seed> <last-seed>` compiles random programs and compares each with
Node, one at a time. `numbers` is number functions (recursion on a counter, loops, constants at single call sites: what
integer and range inference believes), `writes` is number functions that assign (parameters written on some paths, loops that
move their counter before they use it, values a `catch` binds), `absent` is values typed number that are undefined, on their way through
calls, fields, captures and loops (docs/absent_numbers_design.md), `statements` is locals, arrays, object literals, class instances, closures, `switch`,
`try` (store-proven fields, scalar replacement, captures), `features` is snippets over strings, collections, patterns,
coroutines, captures in loops, classes, typed arrays and nullable values, `objects` is objects used as objects (property order
and delete, walks that change what they walk, descriptors, getters and traps that write to a log, spread and rest, JSON
round trips, prototype chains under a hot site, integrity levels, arrays and instances with keys of their own). What differs lands in `build/fuzz/found`, `scripts/fuzz/reduce.py <file>`
cuts it down, and a seed names a program. Three seconds a program on the dev machine. They found five silent wrong values in
their first 300 programs (Session 363), older than anyone had noticed. Run a few hundred seeds after a change to the
analyzer's facts; a value past 2^53 through an int-specialized `+` is the known limit in CLAUDE.md, not a finding.

## 3. Debugging procedure (crashes, wrong values)

Principle: **measurement over theory**. Minimal reproduction → a probe that pins down the mechanism.

1. **Minimize**: sweep the iteration count N (N=0/1/2…), strip features one at a time (remove capture / stop escape).
   Capture the **boundary**, e.g. "hand-unrolled passes but the loop crashes."
2. **Isolate with env knobs** (change behavior and watch the correlation with symptoms = a correlation between symptom count and mechanism-invocation count is the clincher):
   - `TSAOT_GC_YOUNG_THRESHOLD=1` … minor GC on every alloc (maximum collection stress; cells
     never move, so a stale reference can only outlive its cell)
   - `TSAOT_GC_ZAP=1` … poison dead cells with 0xDD (use-after-free detection. **A clean undefined/all-zeros
     = the signature of an unmarked death + region reuse**; 0xDD = a read of a freed cell)
   - `TSAOT_GC_PROTECT=1` … freed cells are zapped and quarantined (up to 64 MiB; `=N` for N MiB)
     instead of reused, and a collection that reaches one aborts naming it: a missing root or
     write barrier (`docs/gc_v2_design.md` §6.8.1)
   - `TSAOT_PUBLISH_PROTECT=1` … a shared worker's region is mapped read-only in every process
     that only reads it (the parent once the worker exited, a checker from its fork): a reader
     writing into a published graph faults instead of reaching the other processes
     (`docs/published_graphs_design.md`). The first thing to run when tsc-ts with two or more
     checkers reports diagnostics that one checker does not.
   - `TSAOT_CRASH_TRACE=1` … SIGSEGV/SIGBUS print the faulting address (and whether it lies in a
     shared worker's region), the process (main or worker) and a backtrace; lldb cannot follow
     the forked children, this can.
   - `TSAOT_FORK_TRACE=1` … each worker fork's cost (the parent's young collection, fork() itself,
     the child's time to its entry and to its exit, a region's use) and a publish walk of 50k
     cells or more; with `TSC_TS_TIMELINE=1` (tsc-ts's own marks) the two clocks agree. The exit
     line ends with the worker's user and system time, its page faults, those that copied a page
     (a write to a page it shares with the process it was forked from, or with its own forks) and
     the heap blocks it took: a worker's system time is its page faults, about a microsecond
     each, and most of a checker's are first reads of pages it inherited, which nothing asks for
     in bulk more cheaply (`madvise(MADV_WILLNEED)` on fresh heap blocks, a megabyte at a time:
     no change in the workers' system time, Session 367).
   - `TSAOT_UNTYPED=1` … isolate whether type-driven optimization (SROA/unbox) is the cause
   - `garnet --stack-check` … every escape-analysis `Stack` object (class instance, scope record,
     closure) lives in a never-reused quarantine and dies with its activation; a dead one the
     collector reaches is reported with its site and C function (`docs/stack_check_design.md`).
     The first thing to run on a value that changes with the stack layout. Whole suites:
     `TSAOT_STACK_CHECK=1 TSAOT_CC="gcc -O2 -DTSAOT_STACK_CHECK" scripts/gate.sh conf all`;
     `TSAOT_STACK_CHECK_CONTINUE=1` reports every site, `TSAOT_STACK_CHECK_FULL_EVERY=N` adds a
     full collection every N minor ones (`TSAOT_GC_FULL_THRESHOLD_BYTES` is no substitute: once
     the heap exceeds it, every allocation collects).
3. **Backtrace** (cheap if the crash is instantaneous):
   ```bash
   cat > /tmp/bt.lldb <<EOF
   settings set target.input-path /tmp/input     # when input comes from stdin
   run
   bt 16
   quit
   EOF
   ( ulimit -s 65520; lldb -b -s /tmp/bt.lldb ./binary ) | grep -E "frame #|stop reason"
   ```
   For deep stacks like selfhost native, use `ulimit -s 65520`.
4. **ASan**: `gcc -O1 -g -fsanitize=address -DTS_ASAN_ENABLED ...`. **★ But an ASan-only guard
   (e.g. the readability probe on `ts_heap_ptr`) can hide a bug that's real in a non-ASan production build** (the C1 lesson). Always confirm whether it reproduces without ASan too.
5. **Runtime measurement `--rt-stats`** (`-DTSAOT_RT_STATS`): GC count/pause, alloc, handle_alloc, the probe-length histogram for find_prop/intern/map_find,
   call_env_malloc, and concat, to stderr (`TSAOT_RT_STATS_FILE=path` for a file).
   Judge perf by "the distribution (hist) and workload dependence, not the avg."
6. **Temporary instrumentation in the runtime**: copy `runtime/ts_rt.c` to `/tmp` → insert `fprintf(stderr,...); fflush(stderr);` →
   `gcc -O2 -c copy.c -o rt_dbg.o` → link with the generated C. Trace the time series of a cell's kind / slot value / promotion and evacuation.
   **fflush is mandatory for stderr** (otherwise it's lost, unflushed, before the crash).
7. **Read the generated C**: `./garnet -c -o /tmp/x.c x.ts`, then `awk '/static tsv fn_0_main/,/^}/' /tmp/x.c`.
   You can see FrameArena/Stack/Heap alloc-site annotations, the AllocObject location of a cell, the env of ts_call, and so on.
8. **Where a real project trails V8, per JS function**: sample the native run (`sample <pid> 2 1 -f run.txt`, a few
   runs) and attribute every sample to its innermost compiled function, the runtime it calls included
   (`scripts/sample_js_functions.py run*.txt`); profile the same workload under Node (`node --cpu-prof
   --cpu-prof-dir=DIR --cpu-prof-interval 250 <driver>.mjs`, then `scripts/node_cpuprof_functions.py DIR/*.cpuprofile`).
   The functions with the largest ratio are the targets: Session 360 found vue's `getLoc` at six times V8's time
   (an object literal whose layout stopped at a conditional value), which a flat runtime profile spread
   across `ts_set_pic` and the property-map functions.

---

## 4. Project search map (where to find what)

| What you're looking for | Location / grep |
|---|---|
| What's being worked on now / recent decisions | **The end** of `docs/TODO.md` (in session-number order; the single source of truth) |
| Design intent by feature | `docs/*_design.md` (classes / generators / exceptions / async / capture_lowering …) |
| The overall GC plan and current status | `docs/gc_moving_plan.md`; the Rust migration plan `docs/refactor_master_plan.md` |
| Runtime implementation (stdlib / GC / boxing) | `runtime/ts_rt.c` (~446KB, one file); `runtime/ts_rt.h` (types, inline, NaN-box macros) |
| The implementation of a given JS API | `grep -nE "ts_<name>\|\"<method>\"" runtime/ts_rt.c` |
| Number/string/coercion conversions | `ts_number_coerce` / `ts_to_num` (raw-bit reinterpretation) / `ts_str_*` / `ts_math_*2` |
| IR→C emission | `analyzer/src/emit_c.rs`; the alloc strategy is in `analyzer/src/codegen.rs` (`decide`) |
| The exporter's scope/capture | `exporter/exporter.ts` (`cellBindings` / `cellAccess` / `captureLoopBody` / `setupForOfCaptureCells`) |
| Conformance tests | `tests/conformance/exhaustive/<category>/*.ts` (V8 oracle; no separate expected file needed) |
| Run/gate scripts | `scripts/*.sh` (the single entry point is `scripts/gate.sh`) |

Keep in mind the whole-program premise that module linking is nearly free thanks to `ts.Symbol` keying + the checker's alias resolution.

---

## 5. Testing after a bug fix (the required gates depend on the kind of change)

**Where the gates run (Session 373, `docs/hosted_ci.md`).** The heavy correctness gates run on GitHub's runners
at every push; the development machine runs the light set and what only it can measure:

```bash
scripts/gate.sh local '<filter>'   # before a push: build, a smoke, the fixtures the filter names (default and
                                   # strict), the benchmark budgets. About a minute.
git push                           # starts the hosted run: unit, ci, conformance in four profiles, syntax,
                                   # bundler, the benchmarks' outputs, the real projects, the GC stress
scripts/gate.sh hosted wait        # its result; a red run prints the failed jobs' logs. Green before main.
```

A hosted failure is reproduced with the suite's command (`scripts/gate.sh hosted suites`), which is one of the
commands below: they all still run locally, one at a time, when a fix needs checking before the next push.

First determine **the kind of change**. This decides what validation you need:

| Kind | Example | Generated C | Required gates |
|---|---|---|---|
| **A. Runtime only** | A behavior fix in `ts_rt.c` | **Unchanged** | conf + unit + gc (+ bench if affected). **parity is irrelevant** (emitc_diff compares generated C). gc is hosted only: `gate.sh gc` refuses to run locally |
| **B. exporter / output change** | A fix that changes the IR / generated C | Changes | conf + bundler + selfconf + **emitc_diff** (if it diverges from the frozen twin, move it to the allowlist) |
| **C. Behavior-preserving Rust refactor** | A non-functional change to emit_c.rs | Byte-identical is the goal | **byte-parity via emitc_diff** is primary. conf/unit too |

Commands (single entry point `scripts/gate.sh <cmd>`):

```bash
scripts/gate.sh conf all      # all conformance (V8 differential) ★ main gate
scripts/gate.sh unit          # runtime unit + analyzer unit
scripts/gate.sh gc            # GC stress (threshold=1 × O2/ASan/runtime): hosted only, refused on a development machine
scripts/gate.sh bundler       # module bundling (multi-file fixtures; a .tsx beside entry.ts tests JSX: mf picks the transform by pragma)
scripts/gate.sh bench [flt]   # correctness of 99 benchmarks + time budget
scripts/gate.sh selfconf      # V8 differential of the frozen twin
scripts/gate.sh parity        # = scripts/emitc_diff.sh (Rust emit vs frozen-TS emitc, byte-wise)
scripts/gate.sh ir-parity     # determinism of exporter output (snapshot comparison)
```

**Add a minimal test to conformance for every new feature/fix** (just drop in `tests/conformance/exhaustive/<cat>/xxx.ts`.
V8 is the oracle, so no expected file is needed. But **the default is typed** = ill-typed input gets REJECTED, so
for things like loose coercion, either use `any` to make it typed-valid, or put it in a separate track).

### When emitc_diff diverges from the frozen twin

When an exporter/analyzer change produces a new IR/optimization pattern, **the frozen `analyzer_ts` and Rust can diverge**.
- If **both outputs are correct** (they match V8) and the difference is an alloc-strategy name (Stack↔FrameArena etc., identical behavior) → **benign**.
  Add a `parity\t<category>/<slug>\t<reason>` line to `scripts/frozen_known_diffs.tsv` to allowlist it (DIFF→KNOWN).
- If the frozen side produces a wrong value → since the frozen side must not be modified, record it in the allowlist the same way (Rust is production and correct).

### Completion criteria (CLAUDE.md)

**`gate.sh local` green on the development machine (the benchmark budgets are there) and the hosted run that covers the commit green** (`gate.sh hosted wait`: all conformance in its four profiles, unit, ci, syntax, bundler, the real projects, the GC stress; a gate that nothing runs goes stale, as `gate.sh ci` did until Session 358 and `gate.sh syntax` until 373), plus selfconf/emitc_diff if you touched the exporter.
**Zero perf regression** (if you add a branch to the hot path, gate it behind a single predictable branch).

---

## 6. Committing

- **The message is in English** (user instruction). The body is "what and why" + a trailing `Verified:` line (the results of every gate you ran).
  For silent-miscompile fixes, you may also add a `Lesson:` paragraph.
- **Straight-line commits to main** (a solo project; the whole history is main). **Do not commit until the user says "commit."**
- Internal code identifiers and the cargo binary name are still `tsaot` (renaming is on hold because the blast radius is large). Do not bulk-replace without an explicit instruction.
- **Always append progress to the end of `docs/TODO.md`** (do not put progress in memory).

---

## 7. Gotchas (hard-won; they bite every time)

- **zsh vs bash**: don't source bash-assuming functions (like `dt`) from zsh. Factor probes out into a bash file.
- **`garnet -o` requires `.c`** (§1).
- **An ASan-only guard hides a bug that's real in a non-ASan production build**. Always confirm with large non-ASan inputs too (the C1 crash surfaced this way).
- **The selfhost milestone is the only net for scale-dependent UB**: even when small-input conformance is all green, there are bugs that first surface
  on the 66k-instruction selfhost (`scripts/bench_selfcompile.sh`'s emit-native takes hundreds of seconds = heavy. **Requires an agreed time window**).
- **Don't leave heavy gates/benchmarks running in the background**: keep them in the foreground + a watchdog (detect a stuck fixture binary via etime×cpu and kill it).
  Absolute numbers under machine load are untrustworthy → **for A/B, alternate runs on the same input (ABAB)**, via rt.o swap or a full-build comparison.
  The instruction A/Bs that do: `scripts/tsc_ts_insn_ab.sh <rounds> <A> <B>` for tsc-ts, `scripts/real_insn_ab.sh <rounds> <A> <B>` run inside
  `build/real/<name>` for a real project's drivers (`build/real/<name>-work/driver.<tag>`); both compare the outputs.
- **-0 (negative zero)**: behavior diverges between a `< 0` test (which treats -0 as non-negative) and a sign-bit test. `%f`/printf prints -0 as "-0", so
  route the absolute-value path through `fabs`.
- **cell / capture**: when a closure captures a loop variable, variable writes must go through the capture cell (StoreField VALUE).
  Captured `const`/`let` declared in the loop **body** get a fresh cell per iteration (`emitPerIterationBodyCells`).
- **Type-driven optimization (unbox/SROA) easily drops values**. Watch out for `never`/conditional types and per-body processing; err on the safe side.
- **A namespace mismatch between METHOD keys and FIELD keys** is a frequent culprit in silent-DIFFs. Keep double-storage symmetric across every mutation operation.

---

- **`dt` caches the regexp/unicode support objects (`build/regexp/*.o`, `build/quickjs/*.o`) and does
  not rebuild them when their sources or `runtime/ts_rt.h` change.** A stale adapter object shows up as
  a link error such as `Undefined symbols: _ts_number_coerce` (a symbol that has since become
  `static inline`). After editing anything under `runtime/regexp/` or the runtime header, run
  `rm -f build/regexp/*.o build/quickjs/*.o` before the next `dt`. The gates build their own copies.
- **Per-site statistics builds (`TSAOT_SITE_STATS=1`, `TSAOT_NATIVE_STATS=1`) must compile the
  generated C at `-O0`.** With the statistics macros expanded into every inline cache probe the
  compiler's C takes more than 50 CPU minutes at `-O1` (two abandoned attempts in Session 350);
  at `-O0` it takes one minute and the counts are the same. Regenerate with the statistics
  environment, then compile `compiler.c` yourself with `-O0 -DTSAOT_RT_STATS -include
  benchmarks/typescript_native/host.h` plus the mimalloc flags, link it against a `-DTSAOT_RT_STATS`
  runtime and the regexp/unicode objects of a complete build (set `ROOT` before sourcing
  `scripts/lib/regexp_link_flags.sh`), and run one `--noEmit` compile with `TSAOT_RT_STATS_FILE`.
  The dump lists the 400 hottest sites; `sites.json` of the matching build maps site ids to
  source spans and kinds (`cell` = scope record, `closure`, `array`, `object`).
- **The native build scripts build parallel units by default (Session 352,
  `docs/build_split_design.md`):** they write `units/` instead of `tsc-ts.c`/`compiler.c` and cache
  objects in `build/unit-cache` by content (the unit, the preprocessed header with its macros, the
  command). `TSAOT_NATIVE_UNITS=0` builds the one file (the statistics build above needs it). Compare
  like with like in an A/B: a units build (ThinLTO) is 1-4% faster than a one-file build of the
  same source.

### Profiling a native build (where the time goes)

Two tools that look right are wrong on garnet's binaries, and one works:

- **`sample`** (macOS) walks the stack by frame pointers and truncates the
  checker's deep recursion: 95% of its "leaves" were mid-stack return
  addresses (`mov x3, x0` after a `bl`), so a `sample` profile of tsc-ts
  attributes everything to call sites.
- **An interval timer (`setitimer(ITIMER_PROF)` + SIGPROF)** delivers the
  signal when the thread next leaves the kernel, so it lands on code that
  takes page faults and system calls: a first look put 70% of tsc-ts in
  `bzero`/`memmove` (fresh heap pages being touched), which two variant
  builds then disproved (inline per-cell zeroing, prefetching the next free
  run: wall unchanged).
- **The measured build of tsc-ts** (session 352, slice AG): `TSAOT_NATIVE_CC='cc -O2
  -gline-tables-only -fomit-frame-pointer'` with `TSAOT_UNITS_JOBS=3` on a shared
  machine. Since the `default.pgo` slice the build is profile-guided by default
  (`docs/pgo_design.md`: two compile passes and a training run, about 55 s more
  at three jobs); `TSAOT_PGO=off` gives the plain binary, and an A/B of two
  profile-guided builds resolves no less than the build-to-build variation of
  the training (recorded there). The same training run records the regular expressions the
  program built at run time into `default.regexps` beside `default.pgo` (Session 358,
  `docs/regexp_vm_design.md` "The native tier for run-time patterns"): the build compiles native
  matchers for them into one object (`tsaot regexps <file>`), the runtime binds them by content,
  `TSAOT_REGEXP_TRACE=1` prints each binding, and `--regexps off` / `TSAOT_REGEXPS=off` leaves
  them on the interpreter. The real-project runner trains with `TSAOT_REAL_PGO=train` and
  applies an earlier training by default (`off` for the plain build the older numbers come
  from). Omitting the frame pointer is worth 0.9% of the instructions (the
  generated code is thousands of small functions; the runtime and the collector
  never read frame pointers, the collector scans the stack by words, and crash
  backtraces still have the compact unwind info). Only the profiling build keeps
  `-fno-omit-frame-pointer`: the sampler reads the caller's PC through it.
- **Reading the symbols** (Session 356): a generated function's C symbol is
  `fn_<id>_<debug name>`, the name derived from the source context by the
  exporter (`debugNameOf`): a class member is `Dep_track`, `Dep_get_dirty`,
  `Dep_ctor`; a named function keeps its name (`track`); an anonymous function
  takes the binding or property it is assigned to (`isRef`, `iterator_next`),
  the callee it is passed to (`reactivityRound_computed`, `makeMap_arrow` for
  `makeMap`'s returned arrow) or its enclosing function (`track_arrow`). The
  `_d` / `_i64` / `_f64` suffixes are the direct entries, `_resume` a
  coroutine's resume function. Every C body starts with
  `/* src: <file>:<line>:<col> */` (the file relative to the working
  directory), so `grep -n 'src: .*dep.ts:120' driver.c` finds a function from
  its source and `scripts/sample_tree.py -c <driver.c or units dir> <sample> <mode>`
  and `scripts/prof_pc.py` (from the units dir it is given) print each
  generated function with its source position. The JS-visible `fn.name` is a
  separate IR field (`name`); the debug name never reaches the program.
- **`TSAOT_PROF_PC=<file>`** (runtime/ts_rt.c, `prof_pc_init`): a sampler
  thread suspends the main thread every `TSAOT_PROF_PC_US` microseconds
  (default 100), records its PC, link register and the frame's saved return
  address. Forked workers (tsc-ts's parse workers and checkers) profile
  themselves the same way and each writes `<file>.<pid>` at its exit, so a
  parse worker's bind or a checker's check can be read apart from the main
  thread's. Sampling as many processes as cores halves the sample rate;
  proportions hold.
  It records the PC, link register and the frame's saved return
  address, and writes a histogram at exit. Wall-clock sampling from another
  thread has neither bias. `scripts/prof_pc.py <file> <binary> <units dir>`
  prints the shares by symbol, by generated-C line (with the line's text)
  and by machine-instruction class (frame-slot loads and stores, prologue,
  boxing moves, field loads after an untag, ...), and names system-library
  functions with their nearest caller in the program. The binary needs line
  tables that survive the link: build the units with `TSAOT_UNITS_LTO=0` and
  `TSAOT_NATIVE_CC='cc -O2 -gline-tables-only -fno-omit-frame-pointer'`
  (ThinLTO's line tables stay in temporary objects atos cannot find). The
  no-LTO build runs about 2% more instructions than the LTO build; the
  shares are what to read. Example (tsc-ts, one thread, the TypeScript
  compiler project, Session 352): generated code 57%, runtime 37%, system
  libraries 6%; in the generated code, stack loads and stores (frame slots
  and the C compiler's spills) 20%, prologues and epilogues 14%, boxing
  moves 7%.
- Over the same histograms, `scripts/insnclass.py <binary> <pcs>...` counts
  the samples in generated code by the class of the instruction they fall on
  (an upper bound for what removing that kind of work saves: frame set-up,
  loads, the frozen byte's check, number conversions) and
  `scripts/framefns.py <binary> <pcs>...` the frame instructions by
  function, with their size and call sites. Over the IR after SROA
  (`analyzer/target/release/tsaot <program.json> sroa > ir.json`),
  `scripts/entrypot.py <ir.json> <binary> <pcs>...` bounds an entry without
  a frame (functions with a return reachable through instructions that
  change nothing) and `scripts/deadcaps.py <ir.json>` finds the capture
  parameters no function reads. (Session 367's; in its build/s367 until
  Session 370.)
- **Inclusive time** (`scripts/sample_inclusive.py -- <command>`, Session
  373): where the PC sampler says in which function the instructions are,
  this says under which: the system's stack sampler (`sample`) on the
  thread that runs the program, a recursion counted once, shares of the
  samples under generated code. It needs a build whose units keep frame
  records (`TSAOT_NATIVE_CC='cc -O2 -gline-tables-only
  -fno-omit-frame-pointer -mno-omit-leaf-frame-pointer'` for
  `scripts/tsc_ts_variants.sh`; without them the sampler sees leaves only)
  and stops the command in the loader until the sampler has read the
  binary, so a run of half a second is sampled whole. `--match RE` for the
  functions of one subject, `--keep FILE` for the sampler's own report.
- **Where the tested arrays come from** (`scripts/prof_array_origins.py
  <pcs> <binary> <units> [program.json]`, Session 373): the samples on
  lines with a tested array access, by what defines the receiver in its
  function (a parameter, a field read and by which guard, a call's result,
  an element of another array). It decided which fact to build first.
- A **measurement variant** settles what a profile only suggests: build the
  binary with one mechanism removed (a header copy with a function stubbed,
  a regex over the generated C, an env knob) and compare instructions and
  wall with outputs identical; an unsound variant (the GC switched off by a
  1 GB nursery and a 4 GB full threshold, a check dropped) is fine for a
  ceiling, never for a commit. `scripts/lib/units.sh`'s cache makes a
  variant a relink when only the header or the runtime changed.
  Variants that are knobs of the analyzer, for `scripts/tsc_ts_variants.sh`
  (Session 373): `TSAOT_MEASURE_UNGUARDED=1` (unsound: no receiver test on
  any struct access, the ceiling of proving receivers),
  `TSAOT_FROZEN_STORES=0` (unsound in a program that freezes),
  `TSAOT_ENTRY_SPLIT=0` / `TSAOT_ENTRY_SPLIT_MAX` / `_MIN` (the entries
  without a frame), `TSAOT_GUARD_NORETURN=0` (the failing side of an object
  test returns again), `TSAOT_UNITS_INLINE_THRESHOLD=0` (the link's inliner
  at the C compiler's own threshold), `TSAOT_KNOWN_ARRAYS=0` /
  `TSAOT_KNOWN_ARRAY_LITERALS=0` (the locals known for arrays are tested
  again), `TSAOT_MEASURE_ARRAYS=param,field,call,builtin` (unsound: the
  arrays that arrive from those places taken for arrays, the ceiling of a
  fact about each), `TSAOT_LENGTH_STORE=0` (an array's `length = n` by the
  property cache again), `TSAOT_ARRAY_FIELDS=0` (no array fields: every
  field's array is tested again; `TSAOT_ARRAY_FIELDS_LOG=1` prints the
  rounds and the proven fields, `=name,...` what lowered a name),
  `TSAOT_PARAM_CLASS_HINTS=0`
  (unsound: a parameter's class and a resolved call's receiver are not
  tested, a sibling's object is read by the wrong layout; what the tests
  cost), `TSAOT_CHECKED_NUMBERS=1` / `=0` (what an `any` gives a number is
  tested, as in a program of more than 2,000 functions, or followed), `TSAOT_NULLISH_RECEIVERS=0`
  (no object test of a class-typed parameter's access and of a resolved
  call's receiver: undefined there is a fault again; `=params`, `=calls`
  keep one kind).
- **The proof-check build** (`TSAOT_PROOF_CHECK=1`, Session 373,
  docs/receiver_proofs_design.md "Checking what the compiler trusts"): the
  generated code asserts what it uses without a test (a class-typed
  parameter and a method's `this` hold an instance), a violation prints the
  place and aborts. Run the suite under it for any change that removes a
  test from a typed access:
  `TSAOT_PROOF_CHECK=1 TSAOT_CONF_STRICT=1 scripts/gate.sh conf all`
  (915/915); a tsc-ts variant `up-pc:TSAOT_PROOF_CHECK=1` run with
  `TSAOT_PROOF_CHECK=report` lists the places and goes on. One is a define of the header, on the C compiler's command line
  (`up-m3:TSAOT_NATIVE_CC=cc -O2 ... -DTSAOT_MEASURE_ARRAY_TRUST`): unsound,
  every receiver of an element read and of a length taken for an array, the
  ceiling of proving arrays. A statistics build is both compile
  commands with `-DTSAOT_RT_STATS` (`TSAOT_HOST_CC`, `TSAOT_NATIVE_CC`) and a
  run with `--singleThreaded` and `TSAOT_RT_STATS_FILE=<file>`: cells and
  bytes by kind, what died young, the sites (their source lines are in the
  build's `sites.json`, their files by the `/* site N */` comment of the
  generated C and the `/* src: */` of the function around it).

### Where a program's memory is

`TSAOT_MEM_STATS=1` prints the heap's blocks, kinds and classes at the exit (levels 2 to 4 more:
`ts_mem_stats_dump`). For the questions after that, take the heap itself:

```bash
TSAOT_MEM_STATS=1 TSAOT_MEM_STATS_GC=1 TSAOT_HEAP_SNAPSHOT=/path/h.snap ./program   # any build, no flags
scripts/heap_snapshot.py /path/h.snap                # by kind and class: alive, garbage
scripts/heap_snapshot.py /path/h.snap arrays         # lengths, slack, which fields hold them (buffers: typed arrays)
scripts/heap_snapshot.py /path/h.snap unreferenced   # garbage no word of the heap refers to: it was never stored
scripts/heap_snapshot.py /path/h.snap fields top:10  # what each field of the largest classes holds
```

The file is as large as the heap. "Alive" is what the collection at the exit marked, so the garbage of a program that
never collected is what it allocated in vain: its peak is the sum. What is outside the heap (mimalloc's, shown by
vmmap as IOAccelerator, the binary, the stacks) is in `footprint <pid>` under `TSAOT_MEM_STATS_PAUSE=<s>`.

## 8. 30-second summary (the shortest single-bug fix)

1. Read the tail of `docs/TODO.md`.
2. Compare node (V8) and garnet output with a bash probe → minimally reproduce the DIFF.
3. Make a targeted fix in `runtime/ts_rt.c` or `exporter/exporter.ts` (verify with generated C / lldb / RT_STATS / temporary instrumentation).
4. Add a regression test to `tests/conformance/exhaustive/…`.
5. `scripts/gate.sh local '<the fixture>'`, push, `scripts/gate.sh hosted wait` (the full set runs on GitHub's runners, `docs/hosted_ci.md`).
6. Append a session note to the end of `docs/TODO.md`. Commit on the user's instruction (English, with a `Verified:` line).

### Gotcha: a test that forks runs under a process cap and a time limit

A program with workers (`node:worker_threads`, the fork workers) can fork
without end when a binding is wrong (a child that believes it is the main
thread starts the program again: 4,000 processes in ten minutes once). Run such
a `dt`/`mf` under `ulimit -u $(( $(ps -u $(id -u) | wc -l) + 150 ))` and
`perl -e 'alarm 400; exec @ARGV' -- bash -c '...'` (macOS has no `timeout`),
and `killall -9 dt` after a failure.

### Gotcha: measure the pattern kernels under the strict profile

`scripts/pattern_bench.sh` compiles with `--strict` by default now (`PB_PLAIN=1` for the
plain profile). The class hints and the unboxed numeric fields are strict-profile
features: `class_enum_fields` runs 4.5x faster strict than plain, so a plain-mode
table ranks the wrong kernels first. A kernel's cycles can stay put while its
instructions halve (`switch_dispatch`, a loop-carried double/int32 round trip):
judge a latency-bound kernel by cycles (`/usr/bin/time -l`), and test a hypothesis
by hand-editing the generated C (`build/dt.c`) and relinking against `build/rt.o`.
The runtime's counters: build with `-DTSAOT_RT_STATS` (both the runtime object and
the generated units) and run tsc-ts with `--singleThreaded`, or a worker's counters
are lost at its `_exit`. Parallel shell calls share one working directory: a `cd`
in one lands the others elsewhere; use absolute paths.

### Gotcha: measure tsc-ts with `TSAOT_CPUS=1`

Since the benchmark runs on lib/node, `os.availableParallelism()` reports the
machine's CPUs and tsc-ts starts that many parse threads; the recorded A/B
numbers are one checker on one CPU. `TSAOT_CPUS=1` (read by the host's
`cpus()`) pins it; the PGO training command in `build_tsc_ts_native.sh` sets
it too.

### Gotcha: `dt` hangs on a program that reads standard input

`dt` runs node and the native binary with the terminal's stdin. A program
that reads `process.stdin` (or `readline` over it) waits for end of file
forever, and the whole `bash -c` pipeline shows nothing until then. Run such
probes with `< /dev/null` on the `dt` call, then feed the compiled
`build/dt` a pipe by hand (`printf 'a\n' | ./build/dt`), and compare with
`printf 'a\n' | node build/dt.mjs`.

### The regexp engine's objects and its own differential loop

`tsaot_prepare_regexp_objs` (`scripts/lib/regexp_link_flags.sh`) compiles
`runtime/regexp/rx_engine.c` (the engine: parser, compiler, VM, Unicode
tables) and `runtime/regexp/ts_regexp_adapter.c` into `$work/regexp/`, and
rebuilds either when a file under `runtime/regexp/` (or `ts_rt.h` for the
adapter) is newer than the object, so an edit is picked up by `dt`, the
conformance gate and a relink without deleting caches. The engine's own loop
(no runtime, no node per case): `node tests/regexp/rx_diff.mjs [--random N]
[--seed S] [--show K]` builds `build/rx_cli` from the engine sources and
compares tens of thousands of (pattern, flags, input, start) cases with V8's
capture indices in seconds; `--native` runs the same cases through the native
tier instead (`rx_cli -E` writes the C of every pattern's matchers, the driver
is rebuilt over it: the emitter and the interpreter must agree on every case);
`build/rx_cli -d <hex pattern> <flags>` prints a program's disassembly. The
analyzer links the engine (`analyzer/build.rs`): a change under
`runtime/regexp/` rebuilds `tsaot` on the next `cargo build`, and a program's
matchers are emitted by that binary, so rebuild it after an engine edit before
reading a `dt` result. The conformance side is `scripts/gen_regexp_corpus.py`
(the `vm_*` fixtures; regenerate after a change to the generator and commit
them). The design and the V8 behaviours mirrored on purpose:
`docs/regexp_vm_design.md`.

### The conformance runner in parallel shards

`TSAOT_CONF_JOBS=8 scripts/run_conformance.sh exhaustive` runs eight shards at
once (each a child with `TSAOT_CONF_SHARD=i/8`) and merges their counts: the
exhaustive tier in about a minute instead of three, and the GC stress gate,
whose stages call the runner, in nine minutes instead of seventeen. A full
gate run (parity, selfconf, unit, bundler, conformance plain, strict and
protect, GC stress, the tsc-ts build) takes about fifteen minutes with it.

### Profiling one phase of a run

`TSAOT_PROF_PC_RAW=<file>` beside `TSAOT_PROF_PC` writes every sample with its
time in microseconds since the sampler started; `scripts/prof_window.py <raw>
<from ms> <to ms> <out pcs>` aggregates one window into the format
`scripts/prof_pc.py` reads. tsc-ts's own timeline (`TSC_TS_TIMELINE=1`, marks
on stderr in ms since the process started, the sampler starting a few ms
later) gives the windows: the loader's walk is the parse, "program built" to
"syntactic diagnostics" the bind, to "semantic diagnostics" the check, to
"exit" the emit. Several runs are added up by giving their raw files separated
by commas (each run has its own load address; the later runs' addresses are
moved to the first's). `scripts/prof_merge.py <out pcs> <pcs>... [--drop poll]`
does the same for the profiles of several processes (`TSAOT_PROF_PC` writes
`<path>.<pid>` for every worker; a worker waiting for a message sits in `poll`),
and `scripts/prof_fn.py <pcs> <binary> <symbol> [--min N] [--lines]` prints one
function's instructions with the samples beside each (a ThinLTO build has the
symbols; the C lines need `TSAOT_UNITS_LTO=0`). A sample lands on the instruction
after the one that waited: a load's cost is on its user, a mispredicted branch's
on its target.

`scripts/prof_ops.py <pcs> <binary> <units dir> [--shapes N]` reads the same profile by
the kind of operation the sampled line of generated C is (the emitter writes one IR
instruction a line): function entry and exit, calls of generated functions, plain and
guarded field loads, element reads, Map calls, the frozen test of a typed store, and
the runtime's functions by what they are for (allocation, the collector, strings, ...).
It needs the profiling build (`TSAOT_UNITS_LTO=0`, line tables). tsc-ts, the compiler
project on one thread, Session 373: entry and exit 19%, calls 12%, field loads 10%,
branches 6%, allocation and the collector 13% (in that build, which has no inlining
across units). `scripts/framecensus.py <binary> <pcs>...` says how the sampled
functions set their frames up (at the first instruction: every call pays), and
`scripts/entry_blockers.py` why a function has no entry without a frame
(`docs/frameless_entry_design.md`).

### Gotcha: Math is V8's fdlibm port; do not pin the contraction flags

`Math.exp/log/sin/cos/tan/tanh/...` and `**` are `ts_m_<name>` in the generated C,
the runtime's C translation of V8's `src/base/ieee754.cc` (`runtime/ts_ieee754.c`,
regenerated by `scripts/port_v8_ieee754.py`). Results match Node bit for bit
(`bash tests/math_v8_parity/run.sh`, 100,000 inputs per range per function) only
when the port is compiled with the toolchain's default `-ffp-contract`, because
Node's V8 is built with the default too (its `-ffp-contract=off` is s390x/ppc64
only): on arm64 clang fuses `a*b+c` within an expression, and `-ffp-contract=off`
makes 19 of 100,000 `exp` results differ from Node. So never add contraction
flags or `FP_CONTRACT` pragmas around that file. `Math.pow` is V8's wrapper over
the platform `pow` (`x*x` for `y == 2`, `sqrt` for `0.5`, NaN for `±1 ** ±Infinity`).
The parity oracle keeps the libm names (`TSAOT_IEEE754_MATH=0` in emitc_diff.sh);
the frozen selfconf has a known row for `numbers/math_ieee754`.

### Gotcha: a new `TS_RT_ALWAYS_INLINE` helper must be allowlisted

`tests/runtime_inline_policy_gate.sh` enumerates every always-inline
helper in `runtime/ts_rt.h` against a `case` allowlist. A new one fails
it with "unexpected always-inline runtime helper"; the **unit** gate and
the **gc** gate both embed that check, so a `GC-STRESS FAILED` whose
sub-tests all passed is this (Session 350, x33). Add the name to the
allowlist in the same change.

### Gotcha: a cold-path edit can move a hot helper out of line

clang decides per build whether to inline a `static inline` helper, and
call sites added elsewhere, cold ones included, can flip that decision
inside a hot loop. GC v2 Y1 step 1b added six root visits and
`gc_visit_slot` became a call in `gc_scan_cell`: +1.1% instructions on the
compiler while the wall clock stayed within noise. Read the instruction
count of every A/B; when it moves on a change that should not touch the
hot path, compare the hot functions of the two runtimes (`objdump -d -r`
of each relinked `rt.o`, counting the `ARM64_RELOC_BRANCH26` calls per
function). Pin such a helper with `TS_RT_ALWAYS_INLINE` (in `ts_rt.c` the
header's allowlist does not apply).

### Measuring a parallel tsc-ts run: each worker's own instructions

A default tsc-ts run is a main process, ten forked parse workers and the forked checkers. The
parent's rusage carries none of a child's instructions, and the wall clock moves with whatever
else the machine runs, so neither says whether a change helped. `TSAOT_FORK_TRACE=1` ends each
worker's exit line with its own instructions, cycles and peak resident set, and
`scripts/tsc_ts_workers_ab.sh <rounds> <checkers> a=<binary> b=<binary>[;ENV=VALUE ...]` alternates
configurations and prints the medians of the two workers the wall clock is made of (the parse
worker and the checker of the largest file, checker.ts on the compiler project) and of all of
each kind. The instructions repeat within 0.1% under a load average of 40; the cycles do not
(they drifted 10% over an hour of other sessions' jobs), so read the instructions there and
take the wall as the minimum and the median of ten or more interleaved rounds once the machine
is quiet.

A profile of one worker: `TSAOT_PROF_PC=<dir>/pcs` writes `pcs.<pid>` per worker; the checker of
the largest file is the file with the most samples among the last forked. A parse worker's file
is mostly `poll` (it waits for its next chunk and the sampler counts wall time): count the samples
in the program's image only, and the parse worker of the largest file is the worker with the most
of them among those with samples in `Scanner_scan` (its publish walk is in it, which a one-thread
profile cut by `TSAOT_PROF_PC_RAW` and `scripts/prof_window.py` does not have).

### Changing tsc-ts: the patches and their check

tsc-ts's sources are changed by patches (`benchmarks/tsc_ts_native/patches`, its README: the
working copy, how a commit becomes a patch). A patch may change how fast the compiler runs and
nothing it prints: `scripts/tsc_ts_corpus_diff.py <binary A> <binary B> --root <TypeScript
checkout>/tests/cases` compiles every file of TypeScript's own `tests/cases/compiler` (6,537)
with a build without the patch and one with it and compares output and exit status (about ten
minutes at three jobs; `--limit 300` for a first look), and `scripts/tsc_ts_insn_ab.sh` compares
the files they emit for the compiler project.

One build under two settings is the same tool with `--env-a` / `--env-b` (and `--count-b TEXT`
for the cases in which B's stderr has TEXT). The statement sharing of patch `0004` is checked
that way, forks forced into the first statements of every case against a checker alone: the
command is in the patches' README. A change to the order in which a checker does things (what it
checks before or after its forks, which process reports what) is run through it before anything
else: both of the patch's defects were found there or by its failing-fork knob, not by the
compiler project, which reports no diagnostic.

Patch `0006` (a file parsed without its largest function's body for the checkers of other files)
has a check of its own, `scripts/tsc_ts_skeleton_check.sh <binary> <TypeScript checkout>`: cases of
two and three files, and the compiler project under options that report hundreds of diagnostics,
each in full, by default and with every body left out (`TSC_TS_SKELETON_BODY=1`). A corpus case is
one file, so the corpus under the same knob checks the parse and the replacement of the file, not
what the checkers of other files read: both commands are in the patches' README. Anything that
changes what a parse thread hands the main thread, or what a checker thread does before its first
file, goes through both.

**What the corpus and the projects do not have** (Session 372 (7): nine patches passed both and
were wrong outside them: wrong diagnostics, none at all with status 0, another number of checkers,
parse threads that died). A corpus case is one well-formed
tree with one file, and the projects are checked by threads that all start and all finish. Since
upstream's base (`benchmarks/tsc_ts_native/upstream`, its README) a patch also goes through:

- `scripts/tsc_ts_fs_same.py <upstream's build> <patched build> --lib <libs>` when it touches a file
  call: 24 trees that differ in their file system only (an import in another case or normal form, a
  directory entered and not read, null bytes, links, the order of the root files, three builds).
- `scripts/tsc_ts_threads_same.py <upstream's build> <patched build> --lib <libs>` when it changes
  how the threads start, end or share: shared statements in an incremental program and a build, a
  checker killed in mid-run, an error in every file (the parse threads that died are counted), the
  number of checkers, and each with workers that cannot be forked (`TSAOT_WORKER_FORK_FAIL`).
- `scripts/tsc_ts_up_same.sh`, which also compares one thread's counts of types, instantiations and
  symbols: a shortcut that skips making one is not a change of the default mode.
- `scripts/tsc_ts_corpus_diff.py A B --root benchmarks/tsc_ts_native/tests/cases --dirs checker` when
  it keeps something read off a type's members: the programs in which a kept answer was wrong.
- A reviewer that did not write it (an agent, read-only, the two builds at hand), told to find where
  the patch is not exact and to show it. Each of the three reviews of that session took an hour or
  two and found every defect; what a review shows becomes a case of one of the gates above first.

**Several builds, one setting apart.** `scripts/tsc_ts_variants.sh <name>[:ENV=VALUE;...] ...`
builds tsc-ts (upstream's entry, plain) once per setting into `build/<name>` (an analyzer knob,
`TSAOT_LDLIBS` for the link), and `scripts/tsc_ts_ab.py <rounds> <projects> <label=binary>...`
alternates any number of builds on one thread over the benchmark projects: the median of the
instructions, the minimum of the cycles, the outputs compared; `scripts/tsc_ts_wall.py` does the
same for a default run's wall clock, read off each run's timeline (the parse's end, the first
checker, the exit). Rebuild nothing while the
variants build. A link that passes LLVM options (`-Wl,-mllvm,...`) has a ThinLTO cache of its
own: the cache's key does not have those options, and before Session 373 a second build with
the same imports and another option was handed the first build's objects (an A/B of two
inlining thresholds that compared one binary with itself).

The wall clock of a default run at millisecond resolution is the timeline's own
(`TSC_TS_TIMELINE=1`: `@<ms> main exit`, milliseconds since the executable was loaded):
`/usr/bin/time` rounds to 10 ms, which is the size of most changes to the parse phase. Take the
minimum and the median of twenty alternating runs. A default run is work on every processor from
the moment the root files are queued (the parse threads, then the checkers and their forks), so
what a change to the schedule gains is what it removes of processors waiting: delaying one process
that has processors to share its work with later costs nothing (the checker of the largest file
started 70 ms late: the end moved by 1 to 3 ms), and work moved from one phase to the other gains
nothing by itself.

### Bringing a technique over from tsrs: the delta harness

tsrs is a Rust port of the compiler tsc-ts ports, with changes of its own that leave its reports
unchanged. One such change brought to tsc-ts is a **delta**: one commit of the working copy, one
patch. `benchmarks/tsc_ts_native/deltas/README.md` is the procedure and `catalog.json` the list
(what tsrs measured, where its note and source are, what was found here);
`scripts/tsc_ts_delta.py` runs everything that is not writing the change:

```sh
export TSC_TS_WORK=build/tsc-ts-garnet TSC_TS_CORPUS=<TypeScript checkout>/tests/cases
scripts/tsc_ts_delta.py status                      # candidates, landed, rejected, with the numbers
scripts/tsc_ts_delta.py probe 'getTypeFactsWorker'  # the technique's upper bound: share of one thread's samples
scripts/tsc_ts_delta.py new <id>                    # a worktree of the working copy, branch delta/<id>
scripts/tsc_ts_delta.py eval <id>                   # the commit against its parent: builds both, compares
                                                    # reports, instructions (one thread, default run), 400 cases
scripts/tsc_ts_delta.py eval <id> --corpus full     # every case, and the forced modes for a structural change
scripts/tsc_ts_delta.py land <id> --name <slug>     # the patch file, the catalog entry
```

`eval` takes any commit or branch of the working copy, so it is also the quickest A/B of an
experiment that is not a delta (four minutes: two builds kept by the sources' tree, six compiles a
side, the counts, 400 cases). Its verdict is by instructions, which do not follow the machine's
load; `--wall N` adds the wall clock for a quiet machine, and a change to the schedule needs it.
One lock serializes every build and run of every invocation.

### Freeing disk: what nothing has used for a week

```sh
scripts/clean_disk.sh            # what would go, what keeps the rest; the list is saved as .git/clean_disk.plan
scripts/clean_disk.sh --apply    # removes what that list holds and nothing else, each item checked again (for a day)
```

It looks at the worktrees (through `scripts/clean_worktrees.sh`), every tree's `build/unit-cache` (the
objects and ThinLTO files no build hit in 7 days, which a build drops only when it ends) and every tree's
`build/` entries. A use is what can be seen: a file a process has open, a file written, a build output run or
mapped, an uncommitted change. APFS sets a file's access time at an exec, at an mmap and at the first read
after a write, never at a later read: a report that was only read for a week looks unused. What the times
cannot tell, a name or a file tells, and the entry stays: `build/NAME` spelled in a tree's files (docs/TODO.md
included), a `.keep` at its top, a git checkout in it, or a note, a patch, a backup or an archive git does not
have (`scripts/lib/saved_work.sh`: a handoff's RESUME.md, a review's proposals, an experiment's diff). A locked
worktree stays (`git worktree lock --reason "<who>: <what for>"`). Work that must outlive a quiet week goes
where one of those finds it.
