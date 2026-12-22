#!/usr/bin/env bash
# Conformance harness: compile each .ts BOTH with tsaot (AOT) and via type-strip
# (V8), and assert identical stdout. V8 is the oracle — no hand-maintained
# expected values. Adding a test = dropping a .ts file under the tier dir.
#
# Usage:  run_conformance.sh <tier> [name-filter-regex]
#   tier = basic | exhaustive | all | dir
# Tiers live under tests/conformance/<tier>/**/*.ts (recursive); `dir` takes every .ts under
# $TSAOT_CONF_DIR (test262's composed programs, scripts/test262/run.sh), deletes each test's files
# when it is done, and marks a run killed by a signal in its output.
#
# Speed: ALL exports happen in ONE node process (shared lib-file cache, per-file
# isolated Program) and ALL V8 refs in ONE transpile process. Runtime compiled
# once. This keeps even thousands of cases practical on a single core.
#
# Env:  TSAOT_CONF_SHARD="i/n"  run only shard i of n (1-indexed) for distribution
#       TSAOT_CONF_STRICT=1      export with the strict type profile (`--strict`)
#       TSAOT_CONF_TIMEOUT=S     kill a test's run (each engine's) after S seconds
#       TSAOT_CONF_RT_OBJ=F      link this runtime object instead of compiling one per run
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TIER="${1:-basic}"
FILTER="${2:-}"
CC="${TSAOT_CC:-gcc -O2}"
TSAOT_LDLIBS="${TSAOT_LDLIBS:-}"
. "$ROOT/scripts/lib/runtime_flags.sh" || exit 1
. "$ROOT/scripts/lib/regexp_link_flags.sh" || exit 1
EX="$ROOT/exporter/exporter.js"
TSAOT="$ROOT/analyzer/target/release/tsaot"
RT="$ROOT/runtime"
WORK="$(mktemp -d)"
fail=0; npass=0; nfail=0

# TSAOT_CONF_JOBS=N (N > 1): the run as N shards at once, each a child of this
# script with TSAOT_CONF_SHARD=i/N and the same arguments; the per-test lines
# pass through and the counts are merged into one summary line. The compile and
# run of each test is the serial part of a run; the machine has the cores.
if [[ -z "${TSAOT_CONF_SHARD:-}" && "${TSAOT_CONF_JOBS:-1}" -gt 1 ]]; then
  jobs_n="$TSAOT_CONF_JOBS"; outs=(); pids=()
  for ((i=1; i<=jobs_n; i++)); do
    o="$WORK/shard_$i.out"; outs+=("$o")
    TSAOT_CONF_SHARD="$i/$jobs_n" bash "${BASH_SOURCE[0]}" "$@" > "$o" 2>&1 &
    pids+=($!)
  done
  rc=0; tpass=0; tfail=0; ttotal=0
  for ((i=0; i<jobs_n; i++)); do
    wait "${pids[$i]}" || rc=1
    grep -v '^\[conf:' "${outs[$i]}"
    line=$(grep -E '^\[conf:[a-z]+\] PASS=' "${outs[$i]}" | tail -1)
    if [[ -n "$line" ]]; then
      p=$(sed -E 's/.*PASS=([0-9]+).*/\1/' <<<"$line"); f=$(sed -E 's/.*FAIL=([0-9]+).*/\1/' <<<"$line"); t=$(sed -E 's#.*/ ([0-9]+)$#\1#' <<<"$line")
      tpass=$((tpass+p)); tfail=$((tfail+f)); ttotal=$((ttotal+t))
    fi
  done
  rm -rf "$WORK"
  echo "[conf:$TIER] PASS=$tpass FAIL=$tfail / $ttotal"
  (( tfail > 0 )) && rc=1
  exit $rc
fi

[[ -x "$TSAOT" ]] || (cd "$ROOT/analyzer" && cargo build --release --quiet) || { echo "analyzer build FAILED"; exit 1; }
[[ -f "$EX" ]] || (cd "$ROOT/exporter" && ./node_modules/.bin/tsc exporter.ts class_extract.ts --module commonjs --target es2020 --skipLibCheck --moduleResolution node --esModuleInterop) || { echo "exporter build FAILED"; exit 1; }

# collect test files for the tier(s)
dirs=()
case "$TIER" in
  basic)      dirs=("$ROOT/tests/conformance/basic");;
  exhaustive) dirs=("$ROOT/tests/conformance/exhaustive");;
  all)        dirs=("$ROOT/tests/conformance/basic" "$ROOT/tests/conformance/exhaustive");;
  dir)        dirs=("$TSAOT_CONF_DIR");;
  *) echo "unknown tier '$TIER' (use basic|exhaustive|all|dir)"; exit 1;;
esac
watchdog() { if [[ -n "${TSAOT_CONF_TIMEOUT:-}" ]]; then perl -e 'alarm shift; exec @ARGV' "$TSAOT_CONF_TIMEOUT" "$@"; else "$@"; fi; }

mapfile_compat() { eval "$1=()"; local _l; while IFS= read -r _l; do eval "$1+=(\"\$_l\")"; done; }
mapfile_compat allts < <(for d in "${dirs[@]}"; do [[ -d "$d" ]] && find "$d" -name '*.ts' ! -name '*_FIXTURE*' | sort; done)
# optional name filter
if [[ -n "$FILTER" ]]; then
  filtered=(); for f in "${allts[@]}"; do n=$(basename "$f" .ts); [[ "$n" =~ ${FILTER} ]] && filtered+=("$f"); done
  allts=(${filtered[@]+"${filtered[@]}"})   # (bash 3.2, the runners': an empty array is "unbound" under set -u)
fi
# optional sharding for distribution across runs (i/n)
if [[ -n "${TSAOT_CONF_SHARD:-}" ]]; then
  si="${TSAOT_CONF_SHARD%/*}"; sn="${TSAOT_CONF_SHARD#*/}"
  sharded=(); idx=0
  for f in "${allts[@]}"; do (( idx % sn == si-1 )) && sharded+=("$f"); idx=$((idx+1)); done
  allts=(${sharded[@]+"${sharded[@]}"})     # (a shard of fewer tests than jobs is empty)
fi

ntotal=${#allts[@]}
if (( ntotal == 0 )); then echo "[conf:$TIER] no tests matched"; rm -rf "$WORK"; exit 0; fi

# build the batch list (name = path-relative slug to avoid collisions across dirs)
LIST="$WORK/list.tsv"; : > "$LIST"
for f in "${allts[@]}"; do
  rel="${f#${TSAOT_CONF_DIR:-$ROOT/tests/conformance}/}"; slug="${rel%.ts}"; slug="${slug//\//__}"
  printf '%s\t%s\n' "$slug" "$f" >> "$LIST"
done

# TSAOT_CONF_UNITS=1 builds every test as parallel units
# (docs/build_split_design.md: tsaot emit --units, scripts/lib/units.sh).
UNITS="${TSAOT_CONF_UNITS:-0}"
if [[ "$UNITS" == 1 ]]; then . "$ROOT/scripts/lib/units.sh"; fi
# runtime once
RT_OBJ="${TSAOT_CONF_RT_OBJ:-$WORK/ts_rt.o}"
if [[ -z "${TSAOT_CONF_RT_OBJ:-}" ]]; then
  $CC -c "$RT/ts_rt.c" -I"$RT" -o "$RT_OBJ" 2>"$WORK/rt.err" || { echo "[conf] runtime compile FAILED"; cat "$WORK/rt.err"; exit 1; }
fi

# portable millisecond clock (macOS BSD date lacks %3N; %N also unsupported).
. "$ROOT/scripts/lib/now_ms.sh"

# batch export (AOT IR) + batch transpile (V8 ref), each in one node process
t0=$(now_ms)
# TSAOT_CONF_STRICT=1 exports with the strict type profile (`--strict`), as a
# project with a strict tsconfig is: the type-driven optimizations it enables
# (monomorphized numeric fields, specialization) are otherwise untested here.
STRICT_FLAG=""; [[ "${TSAOT_CONF_STRICT:-0}" == 1 ]] && STRICT_FLAG="--strict"
node "$EX" $STRICT_FLAG --batch "$LIST" "$WORK/json" >"$WORK/exp.status" 2>"$WORK/exp.err" || true
if [[ "$TIER" == dir ]]; then
  # The V8 oracle as a tree of its own, each case where it is beside its modules: what a case imports (a
  # fixture, the case itself) resolves from there; a JSON, text or bytes fixture is copied as it is
  V8LIST="$WORK/v8list.tsv"
  { while IFS=$'\t' read -r _slug _path; do _r="${_path#"$TSAOT_CONF_DIR"/}"; printf '%s\t%s\n' "${_r%.ts}" "$_path"; done < "$LIST"
    (cd "$TSAOT_CONF_DIR" && find . -name '*_FIXTURE*.ts' | sed 's#^\./##') | while IFS= read -r _r; do printf '%s\t%s\n' "${_r%.ts}" "$TSAOT_CONF_DIR/$_r"; done
  } > "$V8LIST"
  node "$EX" --transpile-batch "$V8LIST" "$WORK/v8" >"$WORK/tr.status" 2>"$WORK/tr.err" || true
  (cd "$TSAOT_CONF_DIR" && find . -type f -name '*_FIXTURE*' ! -name '*.ts' | sed 's#^\./##') | while IFS= read -r _r; do
    mkdir -p "$WORK/v8/$(dirname "$_r")" && cp "$TSAOT_CONF_DIR/$_r" "$WORK/v8/$_r"
  done
else
  node "$EX" --transpile-batch "$LIST" "$WORK/v8" >"$WORK/tr.status" 2>"$WORK/tr.err" || true
fi
t1=$(now_ms)
echo "[conf:$TIER] $ntotal tests | export+transpile ${ntotal} in $((t1-t0))ms"

while IFS=$'\t' read -r slug path; do
  prog="$WORK/json/$slug.program.json"; jsref="$WORK/v8/$slug.js"
  if [[ "$TIER" == dir ]]; then _r="${path#"$TSAOT_CONF_DIR"/}"; jsref="$WORK/v8/${_r%.ts}.js"; fi
  estatus="$(awk -F'\t' -v n="$slug" '$1==n{print $2}' "$WORK/exp.status")"
  if [[ "$estatus" != "OK" || ! -f "$prog" ]]; then
    # a refused program: does V8 refuse it too? (the `dir` tier's summary tells the two apart)
    # (V8=[] when it runs the case through, else its first error line, or its exit status)
    v8note=""
    if [[ "$TIER" == dir ]]; then
      v8o="$(LC_ALL=en_US.UTF-8 watchdog node ${TSAOT_CONF_UNHANDLED_REJECTIONS:+--unhandled-rejections=$TSAOT_CONF_UNHANDLED_REJECTIONS} "$jsref" 2>&1)"; v8rc=$?
      if (( v8rc == 0 )) && [[ -z "$v8o" || "$v8o" == "Test262:AsyncTestComplete" ]]; then v8note=" V8=[]"
      else v8e="$(printf '%s\n' "$v8o" | grep -m1 -E 'Error|Test262:AsyncTestFailure' | cut -c1-100)"; v8note=" V8=[${v8e:-exit $v8rc}]"; fi
    fi
    echo "[conf] FAIL ${slug}: export ${estatus:-?}${v8note}"; grep "\[$slug\]" "$WORK/exp.err" | head -2; nfail=$((nfail+1)); fail=1; rm -f "$jsref"; continue
  fi
  # Default-locale fixtures (Date.toLocale*String without arguments) expect the
  # runtime's fixed en-US subset; pin the oracle so a ja_JP shell does not flip.
  nodeflags=""; grep -q "garnet:" "$jsref" && nodeflags="--import $ROOT/scripts/garnet_scheme_loader.mjs"
  # TSAOT_CONF_UNHANDLED_REJECTIONS=none (test262): a rejection nothing handles is no failure, for V8 and for garnet
  [[ -n "${TSAOT_CONF_UNHANDLED_REJECTIONS:-}" ]] && nodeflags="$nodeflags --unhandled-rejections=$TSAOT_CONF_UNHANDLED_REJECTIONS"
  v8="$(LC_ALL=en_US.UTF-8 watchdog node $nodeflags "$jsref" 2>&1 | tr '\n' '|')"
  # Under TSAOT_COMPACT_REFS a test that stores what a field's declared type leaves out keeps its fields whole:
  # the store is a TypeError there, by design (docs/compact_refs_design.md; tests/compact_refs_gate.sh has those).
  crefs="${TSAOT_COMPACT_REFS:-0}"
  if [[ "$crefs" != 0 ]] && grep -q '^// conf: whole fields' "$path"; then crefs=0; fi
  if [[ "$UNITS" == 1 ]]; then
    TSAOT_COMPACT_REFS="$crefs" "$TSAOT" "$prog" emit --units "$WORK/$slug.units" > /dev/null 2>"$WORK/$slug.an.err" || { echo "[conf] FAIL ${slug}: analyze"; cat "$WORK/$slug.an.err"|head -2; nfail=$((nfail+1)); fail=1; continue; }
    CFILE="$WORK/$slug.units/prog.h"
  else
    TSAOT_COMPACT_REFS="$crefs" "$TSAOT" "$prog" emit > "$WORK/$slug.c" 2>"$WORK/$slug.an.err" || { echo "[conf] FAIL ${slug}: analyze"; cat "$WORK/$slug.an.err"|head -2; nfail=$((nfail+1)); fail=1; continue; }
    CFILE="$WORK/$slug.c"
  fi
  if ! tsaot_prepare_regexp_objs "$CFILE" "$WORK" 2>"$WORK/$slug.rx.err"; then
    echo "[conf] FAIL ${slug}: regexp-link-prep"; head -3 "$WORK/$slug.rx.err"; nfail=$((nfail+1)); fail=1; continue
  fi
  if ! tsaot_prepare_unicode_objs "$CFILE" "$WORK" 2>"$WORK/$slug.uc.err"; then
    echo "[conf] FAIL ${slug}: unicode-link-prep"; head -3 "$WORK/$slug.uc.err"; nfail=$((nfail+1)); fail=1; continue
  fi
  if ! tsaot_prepare_fetch_runtime "$CFILE" "$WORK" "$RT_OBJ" 2>"$WORK/$slug.fetch.err"; then
    echo "[conf] FAIL ${slug}: fetch-link-prep"; head -3 "$WORK/$slug.fetch.err"; nfail=$((nfail+1)); fail=1; continue
  fi
  if [[ "$UNITS" == 1 ]]; then
    if ! TSAOT_UNITS_CC="$CC" TSAOT_UNITS_CFLAGS="-I$RT" TSAOT_UNITS_CACHE="$WORK/unit-cache" \
         tsaot_units_build "$WORK/$slug.units" "$WORK/$slug.bin" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS > "$WORK/$slug.cc.err" 2>&1; then
      echo "[conf] FAIL ${slug}: units build"; head -5 "$WORK/$slug.cc.err"; nfail=$((nfail+1)); fail=1; continue
    fi
  elif ! $CC "$WORK/$slug.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -I"$RT" -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o "$WORK/$slug.bin" 2>"$WORK/$slug.cc.err"; then
    echo "[conf] FAIL ${slug}: gcc"; head -3 "$WORK/$slug.cc.err"; nfail=$((nfail+1)); fail=1; continue
  fi
  if [[ "$TIER" == dir ]]; then
    aot="$( { TSAOT_UNHANDLED_REJECTIONS="${TSAOT_CONF_UNHANDLED_REJECTIONS:-}" watchdog "$WORK/$slug.bin" 2>&1; rc=$?; (( rc >= 128 )) && echo "[signal $((rc-128))]"; } | tr '\n' '|')"
    rm -rf "$WORK/$slug".* "$prog" "$jsref"
  else
    aot="$(watchdog "$WORK/$slug.bin" 2>&1 | tr '\n' '|')"
  fi
  if [[ "$aot" == "$v8" ]]; then
    npass=$((npass+1))
    [[ -n "${TSAOT_CONF_VERBOSE:-}" ]] && echo "[conf] PASS ${slug}  ($aot)"
  else
    echo "[conf] FAIL ${slug}: AOT=[$aot] V8=[$v8]"; nfail=$((nfail+1)); fail=1
  fi
done < "$LIST"

rm -rf "$WORK"
echo "[conf:$TIER] PASS=$npass FAIL=$nfail / $ntotal"
exit $fail
