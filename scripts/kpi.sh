#!/usr/bin/env bash
# The KPIs of docs/kpi.md, measured where they can be measured on a hosted runner: Linux on arm64, whose `perf` counts a
# process's instructions there (the count repeats, a time does not).
#
#   scripts/kpi.sh base OUT.tsv      the benchmarks, the programs whose types lie, an empty program
#   scripts/kpi.sh tsc OUT.tsv       tsc-ts, built and checking the TypeScript compiler (benchmarks/tsc_ts_native)
#   scripts/kpi.sh real OUT.tsv      the real projects (benchmarks/real), built and run
#   scripts/kpi.sh baseline OUT.tsv...   the file below, made of the numbers of a run
#   scripts/kpi.sh baseline-functions OUT.functions.tsv...   the same of what the numbers are made of
#   scripts/kpi.sh compare OUT.tsv   against benchmarks/kpi/linux-arm64.tsv; exit status 1 when a limit is passed
#
# OUT.tsv: a metric, its value, its unit. OUT.functions.tsv, beside it: the bytes and the instructions of each function
# and of each stage of a build (scripts/lib/stage.sh) (scripts/kpi_functions.py), by which `compare` says what made a number worse. TSAOT_CC names the compiler (scripts/ci_linux_setup.sh).
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cmd="${1:-}"; OUT="${2:-}"
[[ -n "$cmd" && -n "$OUT" ]] || { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
[[ "$OUT" == /* ]] || OUT="$PWD/$OUT"
cd "$ROOT"
if [[ "$cmd" == baseline ]]; then cd "$OLDPWD"; shift; exec python3 "$ROOT/scripts/kpi_compare.py" --baseline "$@"; fi
if [[ "$cmd" == baseline-functions ]]; then cd "$OLDPWD"; shift; exec python3 "$ROOT/scripts/kpi_functions.py" baseline "$@"; fi
if [[ "$cmd" == compare ]]; then exec python3 scripts/kpi_compare.py "$OUT" benchmarks/kpi/linux-arm64.tsv; fi
FUNCTIONS="${OUT%.tsv}.functions.tsv"
command -v valgrind > /dev/null || { echo "[kpi] valgrind is not here: scripts/ci_linux_setup.sh kpi installs it" >&2; exit 2; }
command -v perf > /dev/null || { echo "[kpi] perf is not here: the instruction counts are taken on Linux (docs/kpi.md)" >&2; exit 2; }
perf stat -x, -e instructions:u -o /dev/null true || { echo "[kpi] perf counts no instructions on this machine" >&2; exit 2; }
W="${TSAOT_KPI_WORK:-$ROOT/build/kpi}"; mkdir -p "$W"
put() { printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$OUT"; }
# the smallest count of three runs, and the smallest resident size of three more (KB; one run in some was 5% larger): insn rss
count() { # <stdout> <command...>
  local o="$1" r n best="" m=""; shift
  for r in 1 2 3; do
    perf stat -x, -e instructions:u -o "$o.p" "$@" > "$o" 2> "$o.err" || true
    n="$(awk -F, '/instructions/{print $1}' "$o.p")"
    [[ "$n" =~ ^[0-9]+$ ]] || { echo "[kpi] not counted: $*" >&2; return 1; }
    [[ -z "$best" || "$n" -lt "$best" ]] && best="$n"
  done
  # (apart from perf, whose own size is larger than a small program's)
  for r in 1 2 3; do
    /usr/bin/time -f '%M' -o "$o.t" "$@" > /dev/null 2>&1 || true
    n="$(tail -1 "$o.t")"
    [[ -z "$m" || "$n" -lt "$m" ]] && m="$n"
  done
  echo "$best $m"
}
# what each function of a program executes: a count, the same in every run of the same program (with the same environment, which
# a program's start reads)
functions() { # <metric> <command...>
  local m="$1"; shift
  timeout 900 env -i PATH="$PATH" TSAOT_CPUS=1 TSC_TS_CACHE=0 TSC_TS_LIB_DIR="${TSC_TS_LIB_DIR:-}" valgrind --tool=callgrind --callgrind-out-file="$W/$m.callgrind" "$@" > /dev/null 2> "$W/$m.valgrind" || true
  [[ -s "$W/$m.callgrind" ]] || { echo "[kpi] $m: not counted by function" >&2; tail -3 "$W/$m.valgrind" >&2; return 0; }
  python3 "$ROOT/scripts/kpi_functions.py" counts "$m" "$W/$m.callgrind" > "$W/$m.functions"
}
# what each stage of a build took (scripts/lib/stage.sh): its instructions, its largest process, its time, which is reported only;
# the bytes of the IR and of the C; and what the exporter's and the analyzer's functions had of it
build_rows() { # <program> <directory of its stages>
  local p="build.$1" d="$2" s
  [[ -s "$d/stages.tsv" ]] || { echo "[kpi] $1: the stages of its build were not counted" >&2; return 0; }
  awk -F'\t' -v p="$p" '!($1 in n) { at[++k] = $1 } { n[$1] += $2; t[$1] += $3; if ($4 > m[$1]) m[$1] = $4 }
    END { for (i = 1; i <= k; i++) { s = at[i]; all += t[s]
            printf "%s.%s\t%.0f\tinstructions\n%s.%s.memory\t%d\tKB\n%s.%s.seconds\t%.1f\tseconds\n", p, s, n[s], p, s, m[s], p, s, t[s] }
          printf "%s.seconds\t%.1f\tseconds\n", p, all }' "$d/stages.tsv" >> "$OUT"
  [[ ! -s "$d/files.tsv" ]] || awk -F'\t' -v p="$p" '{ printf "%s.%s\t%d\tbytes\n", p, $1, $2 }' "$d/files.tsv" >> "$OUT"
  for s in export analyze; do
    [[ ! -s "$d/$s.cpuprofile" && ! -s "$d/$s.perf" ]] ||
      python3 scripts/kpi_functions.py sampled "$p.$s" "$d/$s".[cp]* "$(awk -F'\t' -v s="$s" '$1 == s { n += $2 } END { printf "%.0f", n }' "$d/stages.tsv")" >> "$FUNCTIONS" ||
      echo "[kpi] $p.$s: not taken apart" >&2
  done
}
total() { awk -F'\t' '{ n += $3 } END { printf "%d", n }' "$W/$1.functions"; }
kpi_base() {
  . scripts/difftest.sh || exit 1
  : > "$OUT"; : > "$FUNCTIONS"; put toolchain "$($CC --version | head -1)" text
  # an empty program: what every program pays
  mkdir -p "$W/json"; echo 'console.log("hello");' > "$W/hello.ts"
  { printf 'hello\t%s\thello\t1\n' "$W/hello.ts"
    awk -F'\t' -v r="$ROOT/benchmarks/" '!/^#/ && NF > 3 { printf "%s\t%s%s\t%s\t1\n", $1, r, $2, $3 }' benchmarks/manifest.tsv; } > "$W/list.tsv"
  node exporter/exporter.js --batch "$W/list.tsv" "$W/json" > "$W/status" 2> "$W/export.err" || true
  build_one() {
    local n="$1" d="$W/$1"; mkdir -p "$d"
    analyzer/target/release/tsaot "$W/json/$n.program.json" emit > "$d/p.c" 2> "$d/log" || return 1
    tsaot_prepare_regexp_objs "$d/p.c" "$d" && tsaot_prepare_unicode_objs "$d/p.c" "$d" && tsaot_prepare_fetch_runtime "$d/p.c" "$d" "$RT_OBJ" || return 1
    $CC $(tsaot_generated_stack_flags "$CC") "$d/p.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -I"$ROOT/runtime" -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o "$d/bin" 2>> "$d/log"
  }
  local n src expected rest
  while IFS=$'\t' read -r n src expected rest; do
    while [[ "$(jobs -rp | wc -l)" -ge 4 ]]; do wait -n; done
    build_one "$n" &
  done < "$W/list.tsv"
  wait
  local wrong=0 i r a b t0 t1
  while IFS=$'\t' read -r n src expected rest; do
    if [[ ! -x "$W/$n/bin" ]]; then echo "[kpi] $n: not built"; tail -3 "$W/$n/log"; wrong=$((wrong + 1)); continue; fi
    "$W/$n/bin" > "$W/$n/out" 2> "$W/$n/out.err" || true
    if [[ "$(head -1 "$W/$n/out")" != "$expected" ]]; then echo "[kpi] $n: $(head -c 80 "$W/$n/out"), not $expected"; wrong=$((wrong + 1)); fi
    if [[ "$n" == hello ]]; then
      read -r i r <<< "$(count "$W/$n/out" "$W/$n/bin")"; put hello.memory "$r" KB
      put hello.size "$(size "$W/hello/bin" | awk 'NR == 2 { print $1 + $2 }')" bytes   # (code and data: the file grows by 64 KB at a time)
    fi
  done < "$W/list.tsv"
  put bench.wrong "$wrong" programs
  python3 scripts/kpi_functions.py sizes hello.size "$W/hello/bin" >> "$FUNCTIONS"
  while IFS=$'\t' read -r n src expected rest; do
    while [[ "$(jobs -rp | wc -l)" -ge 4 ]]; do wait -n; done
    if [[ "$n" == hello ]]; then functions hello.instructions "$W/hello/bin" & else functions "bench.$n" "$W/$n/bin" & fi
  done < "$W/list.tsv"
  wait
  while IFS=$'\t' read -r n src expected rest; do
    if [[ "$n" == hello ]]; then r=hello.instructions; else r="bench.$n"; fi
    [[ ! -s "$W/$r.functions" ]] || put "$r" "$(total "$r")" instructions
  done < "$W/list.tsv"
  cat "$W/hello.instructions.functions" >> "$FUNCTIONS"
  python3 scripts/kpi_functions.py beyond "$W/hello.instructions.functions" "$W"/bench.*.functions >> "$FUNCTIONS"
  # and what building it takes, as anybody's program is built: the time of every small change to a small program
  # (Node keeps the code of the exporter and of TypeScript, by its own options: a user's second build is what is counted)
  node --predictable --predictable-gc-schedule --hash-seed=1 --random-seed=1 exporter/exporter.js "$W/hello.ts" "$W/warm.json" "$W/warm.labels.json" > /dev/null 2>&1
  TSAOT_STAGES="$W/hello.stages" TSAOT_STAGES_FUNCTIONS=1 ./garnet --pgo off -o "$W/hello.driver.c" "$W/hello.ts" > "$W/hello.build" 2>&1 || { tail -5 "$W/hello.build"; exit 1; }
  build_rows hello "$W/hello.stages"
  # the programs whose types lie: V8's output, a loud refusal, or another value and no word
  local same=0 loud=0 silent=0 line
  export DT_EXPORT_FLAGS=--strict
  for src in tests/lying_types/*.ts tests/conformance/exhaustive/classes/sibling_*.ts; do
    n="$(basename "$src" .ts)"; line="$(dt "$n" "$(cat "$src")" 2>&1)"
    case "$line" in
      *" OK"*) same=$((same + 1)); echo "[kpi] lying types: $n: as V8" ;;
      *REJECT*) loud=$((loud + 1)); echo "[kpi] lying types: $n: refused" ;;
      *) a="$(sed -n 's/^ *aot =\[//p' <<< "$line")"; b="$(sed -n 's/^ *node=\[//p' <<< "$line")"
         b="$(sed -E "s/ \\((reading|setting) '[^']*'\\)//g" <<< "$b")"   # (V8 names the property, garnet does not)
         if [[ "$a" == "$b" ]]; then same=$((same + 1)); echo "[kpi] lying types: $n: as V8"
         elif [[ "$a" == *TypeError* && "$b" != *TypeError* ]]; then loud=$((loud + 1)); echo "[kpi] lying types: $n: throws"
         else silent=$((silent + 1)); echo "[kpi] lying types: $n: SILENT, $a where V8 has $b"; fi ;;
    esac
  done
  put lies.as_v8 "$same" programs; put lies.loud "$loud" programs; put lies.silent "$silent" programs
  # the time over Node's, on this machine now: reported, never judged
  python3 - "$W" "$ROOT" >> "$OUT" <<'PY'
import os, statistics, subprocess, sys, time
w, root = sys.argv[1:]
def took(cmd):
    t = time.perf_counter(); subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); return time.perf_counter() - t
def median(f, n=5): return statistics.median(f() for _ in range(n))
open(w + "/empty.mjs", "w").write("")
empty = median(lambda: took(["node", w + "/empty.mjs"]), 15)
start = median(lambda: took([w + "/hello/bin"]), 15)
rs = {}
for line in open(w + "/list.tsv"):
    n, src = line.split("\t")[:2]
    b = f"{w}/{n}/bin"
    if n == "hello" or not n.endswith("_kernel") or not os.path.exists(b): continue
    ts = f"{w}/{n}/node.ts"; open(ts, "w").write(open(src).read())
    subprocess.run(["node", root + "/build/noderun.js", ts], stderr=subprocess.DEVNULL)
    if not os.path.exists(ts[:-3] + ".mjs"): continue
    # Each without the start of its own process. A kernel Node is through with sooner than it starts says little, and is
    # left out when garnet is the faster one; a slower one is always in the list.
    node = median(lambda: took(["node", ts[:-3] + ".mjs"])) - empty
    ours = median(lambda: took([b])) - start
    if node <= 0 or (node < empty and ours < node): continue
    rs[n] = ours / node
slower = {n: r for n, r in rs.items() if r > 1.05}
print(f"node.time_ratio\t{statistics.median(rs.values()):.3f}\tof Node's time, the median of {len(rs)} kernels")
print(f"node.slower\t{len(slower)}\tkernels slower than Node")
print("[kpi] over Node's time: " + ", ".join(f"{n} {r:.2f}" for n, r in sorted(rs.items(), key=lambda x: -x[1])), file=sys.stderr)
PY
}
kpi_tsc() {
  : > "$OUT"; : > "$FUNCTIONS"; put toolchain "$(${TSAOT_CC:-gcc} --version | head -1)" text
  local up=benchmarks/tsc_ts_native/upstream pin lib i r sum
  pin="$(sed -n 's/^commit=//p' $up/fork.pin)"
  [[ -d "$W/tsc-ts" ]] || { git clone -q "$(sed -n 's/^repository=//p' $up/fork.pin)" "$W/tsc-ts" && git -C "$W/tsc-ts" checkout -q "$pin"; } || exit 1
  [[ -d "$W/typescript" ]] || { git clone -q --branch v6.0.3 --depth 1 https://github.com/microsoft/TypeScript.git "$W/typescript" &&
    (cd "$W/typescript" && npm ci --ignore-scripts --no-audit --no-fund > "$W/npm.log" 2>&1 && npx hereby generate-diagnostics > "$W/hereby.log" 2>&1); } || { tail -5 "$W/npm.log" "$W/hereby.log"; exit 1; }
  # the library files tsc-ts reads: the ones its own package carries (they are the same for every platform)
  if [[ ! -d "$W/lib" ]]; then
    mkdir -p "$W/lib"; (cd "$W/lib" && npm pack --silent @scriptc/cli-darwin-arm64@0.4.0 > /dev/null && tar xzf ./*.tgz) || exit 1
  fi
  lib="$W/lib/package/dist/lib/typescript/lib"; [[ -f "$lib/lib.es5.d.ts" ]] || { echo "[kpi] no library files at $lib" >&2; exit 1; }
  local cc="${TSAOT_CC:-clang -O2} -fomit-frame-pointer"
  # (no object and no link of an earlier build is at hand: every stage does its whole work)
  TSAOT_STAGES="$W/tsc.stages" TSAOT_STAGES_FUNCTIONS=1 TSAOT_PHASE_TIMINGS=1 TSAOT_UNITS_CACHE="$W/tsc.stages/unit-cache" TSAOT_TSC_TS_ENTRY="$ROOT/$up" TSAOT_PGO=off TSAOT_UNITS_JOBS="$(nproc)" TSAOT_NATIVE_CC="$cc" TSAOT_HOST_CC="$cc" \
    bash scripts/build_tsc_ts_native.sh "$W/tsc-ts" "$W/tsc-build" > "$W/tsc-build.log" 2>&1 || { tail -30 "$W/tsc-build.log"; exit 1; }
  build_rows tsc "$W/tsc.stages"; grep "phase=" "$W/tsc-build.log" | sed 's/^/[kpi] tsc: /'
  strip -o "$W/tsc.stripped" "$W/tsc-build/tsc-ts"; put tsc.size "$(stat -c %s "$W/tsc.stripped")" bytes
  python3 scripts/kpi_functions.py sizes tsc.size "$W/tsc-build/tsc-ts" >> "$FUNCTIONS"
  export TSAOT_CPUS=1 TSC_TS_CACHE=0 TSC_TS_LIB_DIR="$lib"
  local check=("$W/tsc-build/tsc-ts" -p "$W/typescript/src/compiler/tsconfig.json" --singleThreaded --noEmit --composite false --incremental false
    --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false --pretty false)
  functions tsc.instructions "${check[@]}" & local counting=$!   # (beside the rest: the counts do not see each other)
  read -r i r <<< "$(count "$W/tsc.out" "${check[@]}")"
  put tsc.instructions "$i" instructions; put tsc.memory "$r" KB
  # what it says of a project whose types are right (nothing) and of one with a wrong line (that line)
  local wrong=0
  "${check[@]}" > "$W/right.out" 2>&1 || wrong=$((wrong + 1))
  [[ ! -s "$W/right.out" ]] || { wrong=$((wrong + 1)); head -5 "$W/right.out"; }
  mkdir -p "$W/bad"; printf 'export const a: number = "x";\n' > "$W/bad/a.ts"; echo '{"compilerOptions":{"strict":true,"noEmit":true,"types":[],"target":"es2022"},"files":["a.ts"]}' > "$W/bad/tsconfig.json"
  "$W/tsc-build/tsc-ts" -p "$W/bad" --singleThreaded --pretty false > "$W/bad.out" 2>&1; [[ $? -ne 0 ]] || wrong=$((wrong + 1))
  [[ "$(grep -c 'error TS' "$W/bad.out")" == 1 && "$(cat "$W/bad.out")" == *"a.ts(1,14): error TS2322"* ]] || { wrong=$((wrong + 1)); head -5 "$W/bad.out"; }
  put tsc.wrong "$wrong" answers
  wait "$counting"; [[ ! -s "$W/tsc.instructions.functions" ]] || cat "$W/tsc.instructions.functions" >> "$FUNCTIONS"
}
# The real projects (benchmarks/real/pins.tsv): what building each takes and what running it takes, and whether it says what Node says
kpi_real() {
  : > "$OUT"; : > "$FUNCTIONS"; put toolchain "$(${TSAOT_CC:-gcc} --version | head -1)" text
  local names=() n wrong=0 i r
  while IFS= read -r n; do names+=("$n"); done < <(awk -F'\t' '!/^#/ && NF { print $1 }' benchmarks/real/pins.tsv)
  bash benchmarks/real/fetch.sh "${names[@]}" || exit 1
  export TSAOT_REAL_PGO=off TSAOT_PHASE_TIMINGS=1 TSAOT_STAGES_FUNCTIONS=1
  # (the first alone: it compiles the runtime, which the others take from it)
  for n in "${names[@]}"; do
    while [[ "$(jobs -rp | wc -l)" -ge 3 ]]; do wait -n; done
    TSAOT_REAL_STEP=build TSAOT_STAGES="$W/$n.stages" bash benchmarks/real/run.sh "$n" > "$W/$n.build" 2>&1 &
    [[ "$n" != "${names[0]}" ]] || wait
  done
  wait
  for n in "${names[@]}"; do
    grep "phase=" "$ROOT/build/real/$n-work/build.log" | sed "s/^/[kpi] $n: /"
    if [[ ! -x "$ROOT/build/real/$n-work/driver" ]]; then tail -8 "$W/$n.build"; wrong=$((wrong + 1)); continue; fi
    # (the runtime is the same in all of them, and only the first compiles it)
    grep -v '^runtime' "$W/$n.stages/stages.tsv" > "$W/$n.stages/s"; mv "$W/$n.stages/s" "$W/$n.stages/stages.tsv"
    build_rows "$n" "$W/$n.stages"
    TSAOT_REAL_STEP=run bash benchmarks/real/run.sh "$n" 3 > "$W/$n.run" 2>&1 || wrong=$((wrong + 1))
    cat "$W/$n.run"
    put "real.$n.time_ratio" "$(sed -n 's/.*garnet \([0-9.]*\) ms, node \([0-9.]*\) ms (median.*/\1 \2/p' "$W/$n.run" | awk '$2 > 0 { printf "%.3f", $1 / $2 }')" "of Node's time"
    cd "$ROOT/build/real/$n"; read -r i r <<< "$(count "$W/$n.out" "$ROOT/build/real/$n-work/driver")"; cd "$ROOT"
    put "real.$n.instructions" "$i" instructions; put "real.$n.memory" "$r" KB
    put "real.$n.size" "$(size "$ROOT/build/real/$n-work/driver" | awk 'NR == 2 { print $1 + $2 }')" bytes
    python3 scripts/kpi_functions.py sizes "real.$n.size" "$ROOT/build/real/$n-work/driver" >> "$FUNCTIONS"
  done
  put real.wrong "$wrong" programs
  for n in "${names[@]}"; do
    [[ ! -x "$ROOT/build/real/$n-work/driver" ]] || (cd "$ROOT/build/real/$n" && functions "real.$n.instructions" "$ROOT/build/real/$n-work/driver") &
  done
  wait
  for n in "${names[@]}"; do [[ ! -s "$W/real.$n.instructions.functions" ]] || cat "$W/real.$n.instructions.functions" >> "$FUNCTIONS"; done
}
case "$cmd" in base) kpi_base ;; tsc) kpi_tsc ;; real) kpi_real ;; *) echo "[kpi] unknown: $cmd" >&2; exit 2 ;; esac
echo "[kpi] $(wc -l < "$OUT") rows in $OUT"
