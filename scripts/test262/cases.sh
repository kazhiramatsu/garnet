#!/usr/bin/env bash
# cases.sh <path under test/>...: compose the given test262 cases (files or directories) and run them against V8
# in a directory of their own, build/test262_cases, then print summary.py's verdicts. The full runs' directory,
# build/test262_out (run.sh skips every chunk it has a log for), is not touched: this is the check of a fix
# against the cases it is meant to make pass.
#   TSAOT_T262_SRC=/Users/hiramatsu/dev/garnet/build/test262_src scripts/test262/cases.sh \
#     language/expressions/assignment/target-super-identifier-reference-null.js
# TSAOT_CONF_JOBS (default 3), TSAOT_CONF_TIMEOUT (default 20 s), TSAOT_T262_SRC (default build/test262_src).
set -uo pipefail
[[ $# -gt 0 ]] || { sed -n '2,8s/^# \{0,1\}//p' "$0"; exit 2; }
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SRC="${TSAOT_T262_SRC:-$ROOT/build/test262_src}"
W="$ROOT/build/test262_cases"
rm -rf "${W:?}/gen" "$W/cases.log" "$W/cases.meta"
mkdir -p "$W"
export TSAOT_CC="${TSAOT_CC:-cc -O1}"
RT_OBJ="$W/rt.o"
if [[ ! -f "$RT_OBJ" || "$ROOT/runtime/ts_rt.c" -nt "$RT_OBJ" || "$ROOT/runtime/ts_rt.h" -nt "$RT_OBJ" ]]; then
  $TSAOT_CC -c "$ROOT/runtime/ts_rt.c" -I"$ROOT/runtime" -o "$RT_OBJ" || exit 1
fi
node "$ROOT/scripts/test262/gen.mjs" "$SRC" "$W/gen" "$@" > "$W/gen.log" 2>&1 || { cat "$W/gen.log"; exit 1; }
cp "$W/gen/META.tsv" "$W/cases.meta"
TSAOT_CONF_DIR="$W/gen" TSAOT_CONF_VERBOSE=1 TSAOT_CONF_RT_OBJ="$RT_OBJ" TSAOT_UNTYPED=1 TSAOT_CONF_ORACLE_ESNEXT=1 TSAOT_CONF_UNHANDLED_REJECTIONS=none \
  TSAOT_CONF_TIMEOUT="${TSAOT_CONF_TIMEOUT:-20}" TSAOT_CONF_JOBS="${TSAOT_CONF_JOBS:-3}" \
  nice -n 12 bash "$ROOT/scripts/run_conformance.sh" dir > "$W/cases.log" 2>&1
python3 "$ROOT/scripts/test262/summary.py" "$W" --top 40
