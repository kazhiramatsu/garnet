#!/usr/bin/env bash
# gate.sh — 全回帰ゲートの一枚扉（薄い dispatcher。既存スクリプトの挙動は変えない）。
#
# usage: scripts/gate.sh <cmd> [args...]
#
#   quick               selfhost_gate.sh quick（凍結TS build + selfconf + 3-way smoke）
#   full                selfhost_gate.sh（+ devirt/escape dump / native / diffall / fixpoint）
#   typed | selfbench   typed_selfhost.sh（typed selfhost: parity+diffall+gen3 fixpoint。
#                       selfbench は P4b で自己完結版（pinned 入力+参照C）に置換予定）
#   parity [filter]     emitc_diff.sh（Rust emit vs 凍結TS emitc の byte 比較）+ PASS/FAIL 判定
#   conf [tier] [flt]   run_conformance.sh（tier 省略時 all = basic+exhaustive）
#   syntax              TypeScript構文網羅（合法性/AST/V8差分/明示reject）
#   selfconf [filter]   analyzer_conformance.sh（凍結TS の V8 差分）+ PASS/FAIL 判定
#   bundler             run_bundler_tests.sh（40 fixture）
#   unit                run_runtime_tests.sh + run_unit_tests.sh + tests/closed_receivers.sh + tests/proof_check_gate.sh + tests/type_proofs_gate.sh + tests/array_fields_gate.sh + tests/frozen_classes_gate.sh + tests/compact_refs_gate.sh + tests/typed_json_schema_gate.sh + tests/pgo_build_gate.sh
#   gc                  run_gc_stress.sh (hosted only: refused on a development machine without TSAOT_GC_STRESS_LOCAL=1)
#   nan                 scripts/fuzz/nan_table.sh: where a value typed number is none, a part of the table against Node (hosted)
#   threads             tests/threads_gate.sh: the worker fixtures under the OS-thread workers (TSAOT_THREADS=1)
#   bench [filter]      run_benchmarks.sh（correctness + time budget）
#   bench-correct       ci_bench_correct1.sh + ci_bench_correct2.sh（budget なし全シャード）
#   tsc <root> <mode>   run_tsc_conformance.sh <ts-root> <runtime|loud> [filter]
#   iter                run_golden_iter.sh（96 iteration goldens）
#   ir-parity [snap]    exporter IR の byte 不変ゲート（P1a exporter 分割用・下記）
#   ci                  ci_fast.sh（cargo build + unit + negative 一式）
#   real [name...]      benchmarks/real: the pinned clones (fetch.sh), each driver's output against Node's
#   each <cmd>...       several of the commands above in turn; fails when one did, and says which
#   local [filter]      the local set (docs/hosted_ci.md): build, a conformance smoke (and the fixtures a
#                       filter names, default and strict), the benchmark budgets
#   hosted [cmd]        the hosted run of a commit, where the heavy gates run (scripts/hosted_ci.sh):
#                       status (default) | wait | logs | rerun | run [suite...] | suites
#   kpi base|tsc|compare <tsv>  the KPIs of docs/kpi.md, on Linux/arm64 (scripts/kpi.sh; the suites linux-kpi*)
#
# ir-parity: exporter リファクタの回帰検出器。
#   scripts/gate.sh ir-parity snap   … 現在の exporter 出力を build/ir_parity/snap に固定
#   scripts/gate.sh ir-parity        … 再 export して snap と byte 比較（差分=FAIL）
#   コーパス: conformance basic+exhaustive の typed/untyped batch export
#           + bundler 39 fixture（typed・REJECT はマーカー化）
#           + selfhost_typed.ts(typed) / selfhost.ts(untyped)
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
S="$ROOT/scripts"

die() { echo "[gate] $*" >&2; exit 1; }
usage() { sed -n '2,37p' "$S/gate.sh" | sed 's/^# \{0,1\}//'; exit "${1:-0}"; }

# ---------------------------------------------------------------- ir-parity --
IRP_DIR="$ROOT/build/ir_parity"

irp_build_corpus() { # $1 = dest dir（conf_typed/ conf_untyped/ bundler/ self/ を作る）
  local dest="$1" w
  w="$(mktemp -d)"
  rm -rf "$dest"
  mkdir -p "$dest/conf_typed" "$dest/conf_untyped" "$dest/bundler" "$dest/self"
  [ -f "$ROOT/exporter/exporter.js" ] || die "exporter not built (run scripts/setup.sh)"

  # conformance corpus (basic + exhaustive) — batch export, typed & untyped
  local list="$w/list.tsv"; : > "$list"
  local ts rel slug
  for ts in $(find tests/conformance/basic tests/conformance/exhaustive -name '*.ts' 2>/dev/null | sort); do
    rel="${ts#tests/conformance/}"; slug="${rel%.ts}"; slug="${slug//\//__}"
    printf '%s\t%s\n' "$slug" "$ROOT/$ts" >> "$list"
  done
  node exporter/exporter.js --batch "$list" "$dest/conf_typed" >"$w/t.status" 2>"$w/t.err" || true
  TSAOT_UNTYPED=1 node exporter/exporter.js --batch "$list" "$dest/conf_untyped" >"$w/u.status" 2>"$w/u.err" || true

  # bundler corpus — module graphs, one export per entry (typed)
  local d name
  for d in tests/bundler/*/; do
    [ -f "$d/entry.ts" ] || continue
    name="$(basename "$d")"
    if ! node exporter/exporter.js "$ROOT/$d/entry.ts" \
         "$dest/bundler/$name.program.json" "$dest/bundler/$name.labels.json" \
         >/dev/null 2>"$w/b.err"; then
      # 意図的 REJECT fixture は診断行をマーカーとして固定（診断の安定性も parity 対象）
      grep -i "UNSUPPORTED" "$w/b.err" | head -3 > "$dest/bundler/$name.REJECT"
      rm -f "$dest/bundler/$name.program.json" "$dest/bundler/$name.labels.json"
    fi
  done

  # selfhost corpus — the big real program (typed) + boxed variant (untyped)
  node exporter/exporter.js analyzer_ts/src/selfhost_typed.ts \
    "$dest/self/selfhost_typed.program.json" "$dest/self/selfhost_typed.labels.json" \
    >/dev/null 2>&1 || die "typed export of selfhost_typed.ts failed"
  TSAOT_UNTYPED=1 node exporter/exporter.js analyzer_ts/src/selfhost.ts \
    "$dest/self/selfhost.program.json" "$dest/self/selfhost.labels.json" \
    >/dev/null 2>&1 || die "untyped export of selfhost.ts failed"

  rm -rf "$w"
}

irp_snap() {
  echo "[ir-parity] building snapshot corpus (conf typed/untyped + bundler + selfhost)…"
  irp_build_corpus "$IRP_DIR/snap"
  local n; n=$(find "$IRP_DIR/snap" -type f | wc -l | tr -d ' ')
  ( cd "$IRP_DIR/snap" && find . -type f | sort | xargs shasum -a 256 ) > "$IRP_DIR/snap.sha256"
  echo "[ir-parity] snapshot fixed: $n files under build/ir_parity/snap"
}

irp_compare() {
  [ -d "$IRP_DIR/snap" ] || die "no snapshot — run: scripts/gate.sh ir-parity snap"
  echo "[ir-parity] re-exporting current corpus…"
  irp_build_corpus "$IRP_DIR/cur"
  local same=0 diff_=0 missing=0 extra=0 f rel
  while IFS= read -r rel; do
    if [ ! -f "$IRP_DIR/cur/$rel" ]; then
      echo "  MISSING: $rel"; missing=$((missing+1))
    elif cmp -s "$IRP_DIR/snap/$rel" "$IRP_DIR/cur/$rel"; then
      same=$((same+1))
    else
      echo "  DIFF: $rel"; diff_=$((diff_+1))
    fi
  done < <(cd "$IRP_DIR/snap" && find . -type f | sort)
  while IFS= read -r rel; do
    [ -f "$IRP_DIR/snap/$rel" ] || { echo "  EXTRA: $rel"; extra=$((extra+1)); }
  done < <(cd "$IRP_DIR/cur" && find . -type f | sort)
  echo "[ir-parity] identical=$same diff=$diff_ missing=$missing extra=$extra"
  if [ $((diff_+missing+extra)) -eq 0 ]; then
    echo "[ir-parity] PASS"
  else
    echo "[ir-parity] FAIL（差分の中身: diff build/ir_parity/{snap,cur}/<path>）"
    return 1
  fi
}

# ------------------------------------------------------------------ parity --
run_parity() {
  local out
  out="$(bash "$S/emitc_diff.sh" "${1:-}")" || true
  printf '%s\n' "$out"
  local sum
  sum="$(printf '%s\n' "$out" | grep '^emitc:')" || die "parity: summary line missing"
  case "$sum" in
    *"UNPORTED=0"*) ;; *) die "parity FAIL: $sum" ;;
  esac
  case "$sum" in
    *"DIFF=0"*) ;; *) die "parity FAIL: $sum" ;;
  esac
  echo "[gate] parity PASS ($sum)"
}

run_selfconf() {
  local out
  out="$(bash "$S/analyzer_conformance.sh" "${1:-}" 2>&1)" || true
  printf '%s\n' "$out" | tail -20
  local sum
  sum="$(printf '%s\n' "$out" | grep 'total=' | tail -1)" || die "selfconf: summary missing"
  case "$sum" in *"CCFAIL=0"*) ;; *) die "selfconf FAIL: $sum" ;; esac
  case "$sum" in *"DIFF=0"*)   ;; *) die "selfconf FAIL: $sum" ;; esac
  case "$sum" in *"UNPORTED=0"*) ;; *) die "selfconf FAIL: $sum" ;; esac
  echo "[gate] selfconf PASS ($sum)"
}

# -------------------------------------------------------------------- real --
# The real projects (docs/real_projects.md) as a gate: a plain build of each driver, one run, the output
# against Node's. The times it prints are not a measurement here (TSAOT_REAL_RUNS=3 on a quiet machine are).
run_real() {
  local names=() name rc=0 failed=""
  if [ $# -gt 0 ]; then names=("$@")
  else while IFS= read -r name; do names+=("$name"); done < <(awk -F'\t' '!/^#/ && NF { print $1 }' "$ROOT/benchmarks/real/pins.tsv"); fi
  bash "$ROOT/benchmarks/real/fetch.sh" "${names[@]}" || die "real: a clone is missing"
  for name in "${names[@]}"; do
    TSAOT_REAL_PGO="${TSAOT_REAL_PGO:-off}" bash "$ROOT/benchmarks/real/run.sh" "$name" "${TSAOT_REAL_RUNS:-1}" || { rc=1; failed="$failed $name"; }
  done
  [ $rc -eq 0 ] && echo "[gate] real PASS (${names[*]})" || die "real FAIL:$failed"
}

# ------------------------------------------------------------------- local --
# What a change is checked with on this machine before it is pushed (docs/hosted_ci.md): the tools built from
# the sources as they are, a smoke, and what only this machine can measure. The rest runs on GitHub's runners.
run_local() {
  local filter="${1:-}" rc=0 f stale=0
  # (the build and the tests at a low priority and on a few cores: the machine is someone's desk; the
  # benchmarks at the priority their budgets were set at)
  echo "[gate] local: build"
  (cd "$ROOT/analyzer" && CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-3}" nice -n 12 cargo build --release --quiet) || die "local: analyzer build FAILED"
  for f in "$ROOT"/exporter/*.ts; do [ "$f" -nt "$ROOT/exporter/exporter.js" ] && stale=1; done
  if [ $stale -eq 1 ]; then
    (cd "$ROOT/exporter" && nice -n 12 ./node_modules/.bin/tsc exporter.ts class_extract.ts --module commonjs --target es2020 \
       --skipLibCheck --moduleResolution node --esModuleInterop) || die "local: exporter build FAILED"
  fi
  # (what they read is the text of the runtime: two seconds, and otherwise ten minutes away on a runner)
  echo "[gate] local: the runtime's source gates"
  for f in runtime_inline_policy header_bytes propmap_access header_access value_rep; do
    bash "$ROOT/tests/${f}_gate.sh" || rc=1
  done
  echo "[gate] local: conformance smoke"
  nice -n 12 bash "$S/run_conformance.sh" basic || rc=1
  if [ -n "$filter" ]; then
    nice -n 12 bash "$S/run_conformance.sh" exhaustive "$filter" || rc=1
    TSAOT_CONF_STRICT=1 nice -n 12 bash "$S/run_conformance.sh" exhaustive "$filter" || rc=1
  fi
  echo "[gate] local: benchmark budgets"
  bash "$S/run_benchmarks.sh" || rc=1
  [ $rc -eq 0 ] || die "local FAIL"
  echo "[gate] local PASS: push, and read the heavy gates with 'scripts/gate.sh hosted wait'"
}

# -------------------------------------------------------------------- main --
cmd="${1:-help}"; shift 2>/dev/null || true
case "$cmd" in
  quick)        exec bash "$S/selfhost_gate.sh" quick ;;
  full)         exec bash "$S/selfhost_gate.sh" ;;
  typed|selfbench) exec bash "$S/typed_selfhost.sh" ;;
  parity)       run_parity "${1:-}" ;;
  conf)         exec bash "$S/run_conformance.sh" "${1:-all}" "${2:-}" ;;
  syntax)       exec bash "$S/run_syntax_conformance.sh" ;;
  selfconf)     run_selfconf "${1:-}" ;;
  bundler)      exec bash "$S/run_bundler_tests.sh" ;;
  threads)      exec bash "$S/../tests/threads_gate.sh" ;;   # the worker fixtures under the OS-thread workers (hosted)
  nan)          rc=0   # a twentieth of the table of numbers that are none, the same as a large program is compiled, cases drawn at random
                bash "$S/fuzz/nan_table.sh" 0 20 4 || rc=1
                TSAOT_CHECKED_NUMBERS=1 bash "$S/fuzz/nan_table.sh" 10 20 4 || rc=1
                bash "$S/fuzz/nan_table.sh" single 600 1 4 || rc=1
                bash "$S/fuzz/nan_table.sh" routes 0 1 4 || rc=1
                TSAOT_CHECKED_NUMBERS=1 bash "$S/fuzz/nan_table.sh" routes 1 4 4 || rc=1
                TSAOT_LOOSE_CONTENTS=0 bash "$S/fuzz/nan_table.sh" routes 2 4 4 || rc=1   # (the ways are seen when nobody looks for them)
                exit $rc ;;
  unit)         rc=0
                bash "$S/run_runtime_tests.sh" || rc=1
                bash "$S/run_unit_tests.sh" || rc=1
                bash "$S/../tests/closed_receivers.sh" || rc=1
                bash "$S/../tests/proof_check_gate.sh" || rc=1
                bash "$S/../tests/type_proofs_gate.sh" || rc=1
                bash "$S/../tests/array_fields_gate.sh" || rc=1
                bash "$S/../tests/frozen_classes_gate.sh" || rc=1
                bash "$S/../tests/compact_refs_gate.sh" || rc=1
                bash "$S/../tests/typed_json_schema_gate.sh" || rc=1
                bash "$S/../tests/pgo_build_gate.sh" || rc=1
                bash "$S/../tests/math_v8_parity/run.sh" || rc=1
                [ $rc -eq 0 ] && echo "[gate] unit PASS" || die "unit FAIL"
                ;;
  gc)           # hosted only (docs/hosted_ci.md): half an hour of three cores, the suites `gc` and `gc-knobs`
                if [ -z "${GITHUB_ACTIONS:-}" ] && [ "${TSAOT_GC_STRESS_LOCAL:-0}" != 1 ]; then
                  die "gc: the GC stress runs on the hosted runners, not here: push and read it with 'scripts/gate.sh hosted wait' (TSAOT_GC_STRESS_LOCAL=1 runs it on this machine)"
                fi
                exec bash "$S/run_gc_stress.sh" ;;
  bench)        exec bash "$S/run_benchmarks.sh" "${1:-}" ;;
  bench-correct) rc=0
                bash "$S/ci_bench_correct1.sh" || rc=1
                bash "$S/ci_bench_correct2.sh" || rc=1
                [ $rc -eq 0 ] && echo "[gate] bench-correct PASS" || die "bench-correct FAIL"
                ;;
  tsc)          exec bash "$S/run_tsc_conformance.sh" "$@" ;;
  iter)         exec bash "$S/run_golden_iter.sh" ;;
  ir-parity)    case "${1:-}" in
                  snap) irp_snap ;;
                  "")   irp_compare ;;
                  *)    die "ir-parity: unknown subcommand '${1}' (use: snap / なし=比較)" ;;
                esac ;;
  ci)           exec bash "$S/ci_fast.sh" ;;
  real)         run_real "$@" ;;
  each)         [ $# -gt 0 ] || die "each: name the commands"
                rc=0; failed=""
                for g in "$@"; do
                  echo "=== gate: $g ==="
                  bash "$S/gate.sh" "$g" || { rc=1; failed="$failed $g"; }
                done
                [ $rc -eq 0 ] && echo "[gate] each PASS ($*)" || die "each FAIL:$failed"
                ;;
  local)        run_local "${1:-}" ;;
  hosted)       exec bash "$S/hosted_ci.sh" "$@" ;;
  kpi)          exec bash "$S/kpi.sh" "$@" ;;   # Linux on arm64 (docs/kpi.md)
  help|-h|--help) usage 0 ;;
  *)            echo "[gate] unknown command: $cmd"; usage 1 ;;
esac
