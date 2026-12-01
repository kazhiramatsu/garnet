#!/usr/bin/env bash
# test262 through the conformance runner, directory by directory: compose the cases, compile each in untyped
# mode (a test is plain JavaScript: no annotation to trust) at -O1, compare with V8. Every chunk's log stays
# under build/test262_out; a chunk with a log is skipped, so a stopped run resumes (delete the logs to redo). A
# chunk writes <name>.log.part and renames it when it ends: a run stopped inside a chunk redoes that chunk.
#   scripts/test262/run.sh [subpath...]     default: what is in scope (language, built-ins but Temporal, annexB),
#                                            split at the second level
# TSAOT_CONF_JOBS (default 3), TSAOT_CONF_TIMEOUT (default 20 s), TSAOT_T262_SRC (default build/test262_src).
# TSAOT_T262_OUT (default build/test262_out) for another directory; TSAOT_T262_CHUNK_LIMIT stops a chunk that runs
# longer (a hung export), its log marked: by default 6 s a case, an hour at least (twice the slowest rate seen, three
# jobs on the efficiency cores; language/expressions, the largest chunk, is 11,214 cases: 18.7 hours).
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="${TSAOT_T262_SRC:-$ROOT/build/test262_src}"
OUT="${TSAOT_T262_OUT:-$ROOT/build/test262_out}"; GEN="${OUT%_out}_gen"
mkdir -p "$OUT"
export TSAOT_CC="${TSAOT_CC:-cc -O1}"
RT_OBJ="$OUT/rt.o"
$TSAOT_CC -c "$ROOT/runtime/ts_rt.c" -I"$ROOT/runtime" -o "$RT_OBJ" || exit 1
if [[ $# -gt 0 ]]; then chunks=("$@"); else
  # what is in scope (Kaz, 2026-11-30): language, built-ins but Temporal, annexB; staging, intl402 and Temporal run
  # only when named (summary.py counts them out of scope)
  chunks=()
  for top in language built-ins annexB; do
    for d in "$SRC/test/$top"/*; do
      [[ "${d#$SRC/test/}" == "built-ins/Temporal" ]] && continue
      chunks+=("${d#$SRC/test/}")
    done
  done
fi
for c in "${chunks[@]}"; do
  name="${c//\//__}"
  [[ -s "$OUT/$name.log" ]] && continue
  rm -rf "${GEN:?}/${name:?}"
  node "$ROOT/scripts/test262/gen.mjs" "$SRC" "$GEN/$name" "$c" > "$OUT/$name.gen" 2>&1 || { echo "[test262] gen failed: $c"; continue; }
  cp "$GEN/$name/META.tsv" "$OUT/$name.meta"
  n=$(( $(wc -l < "$GEN/$name/META.tsv") ))
  limit="${TSAOT_T262_CHUNK_LIMIT:-$(( n * 6 > 3600 ? n * 6 : 3600 ))}"
  t0=$(date +%s)
  TSAOT_CONF_DIR="$GEN/$name" TSAOT_CONF_VERBOSE=1 TSAOT_CONF_RT_OBJ="$RT_OBJ" TSAOT_UNTYPED=1 TSAOT_CONF_ORACLE_ESNEXT=1 TSAOT_CONF_UNHANDLED_REJECTIONS=none \
    TSAOT_CONF_TIMEOUT="${TSAOT_CONF_TIMEOUT:-20}" TSAOT_CONF_JOBS="${TSAOT_CONF_JOBS:-3}" \
    nice -n 12 perl -e 'alarm shift; exec @ARGV' "$limit" \
    bash "$ROOT/scripts/run_conformance.sh" dir > "$OUT/$name.log.part" 2>&1
  rc=$?
  [[ $rc -eq 142 ]] && echo "[test262] chunk stopped after $limit s (rc 142)" >> "$OUT/$name.log.part"
  mv "$OUT/$name.log.part" "$OUT/$name.log"
  echo "[test262] $c: $n cases in $(( $(date +%s) - t0 )) s: $(tail -1 "$OUT/$name.log" | cut -c1-60)"
  rm -rf "${GEN:?}/${name:?}"
done
python3 "$ROOT/scripts/test262/summary.py" "$OUT" --top 40 > "$OUT/SUMMARY.txt"
head -1 "$OUT/SUMMARY.txt"
