#!/usr/bin/env bash
# The table of numbers that are none (nan_table.py) against Node.
#   bash scripts/fuzz/nan_table.sh [SHARD SHARDS [JOBS]]     the programs of a shard
#   bash scripts/fuzz/nan_table.sh single N SEED [JOBS]      N cases drawn at random, each a program of its own
#   bash scripts/fuzz/nan_table.sh routes [SHARD SHARDS [JOBS]]   every way to such a place in a program of its own (nan_routes.py)
# TSAOT_NUMBER_CHECK=FILE: the places that read something else as a number (docs/absent_numbers_design.md, "Checking it").
# The programs are exported in batches, as the conformance suite's are, with the strict profile (the driver's default).
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; T="$ROOT/scripts/fuzz/nan_table.py"; export PYTHONDONTWRITEBYTECODE=1
if [ "${1:-}" = single ]; then name="single$3"; jobs=${4:-3}; elif [ "${1:-}" = routes ]; then name="routes${2:-0}"; jobs=${4:-3}; T="$ROOT/scripts/fuzz/nan_routes.py"; else name="table${1:-0}"; jobs=${3:-3}; fi
W="$ROOT/build/fuzz/$name"; export ROOT W; mkdir -p "$W/json" "$W/v8"; rm -f "$W"/*.ts "$W"/*.v8 "$W"/*.aot
if [ "${1:-}" = single ]; then python3 "$T" --single "$W" "$2" "$3"; elif [ "${1:-}" = routes ]; then python3 "$T" --write "$W" "${2:-0}" "${3:-1}"; else python3 "$T" --write "$W" "${1:-0}" "${2:-1}"; fi
export CC="${TSAOT_CC:-cc -O1 -w}" TSAOT_LDLIBS="${TSAOT_LDLIBS:-}"
. "$ROOT/scripts/lib/runtime_flags.sh" && . "$ROOT/scripts/lib/regexp_link_flags.sh" || exit 1
export CC TSAOT_LDLIBS; RT="$ROOT/runtime"; $CC -O2 -c "$RT/ts_rt.c" -I"$RT" -o "$W/ts_rt.o" || exit 1
one() {
  . "$ROOT/scripts/lib/regexp_link_flags.sh"; RT="$ROOT/runtime"; mkdir -p "$1.o"
  while IFS=$'\t' read -r name _; do
    p="$W/$name"; perl -e 'alarm 30; exec @ARGV' node "$W/v8/$name.js" > "$p.v8" 2> "$p.v8.err"
    if [ -f "$W/json/$name.program.json" ] && "$ROOT/analyzer/target/release/tsaot" "$W/json/$name.program.json" emit > "$p.c" 2> "$p.log" &&
       { tsaot_prepare_regexp_objs "$p.c" "$1.o" && tsaot_prepare_unicode_objs "$p.c" "$1.o" && tsaot_prepare_fetch_runtime "$p.c" "$1.o" "$W/ts_rt.o"; } 2>> "$p.log" &&
       $CC "$p.c" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -I"$RT" -lm $TSAOT_FETCH_LDLIBS $TSAOT_LDLIBS -o "$p.bin" 2>> "$p.log"; then
      perl -e 'alarm 30; exec @ARGV' "$p.bin" > "$p.aot" 2> "$p.check"
    else echo "BUILD $name: $(grep -v '^$' "$p.log" 2>/dev/null | head -1 | cut -c1-160)"; fi
    rm -f "$p.bin" "$p.c" "$W/json/$name".*.json
  done < "$1.tsv"
}
batch() {
  TSAOT_BATCH_ESNEXT=1 nice -n 12 node "$ROOT/exporter/exporter.js" --strict --batch "$1.tsv" "$W/json" > "$1.status" 2> "$1.err"
  grep -v "	OK	" "$1.status"; grep -m3 . "$1.err"
  TSAOT_CONF_ORACLE_ESNEXT=1 node "$ROOT/exporter/exporter.js" --transpile-batch "$1.tsv" "$W/v8" > /dev/null 2>&1
  one "$1"
}
export -f one batch
rm -f "$W"/part.*.tsv; split -l 60 "$W/list.tsv" "$W/part."; for f in "$W"/part.??; do mv "$f" "$f.tsv"; done
ls "$W"/part.??.tsv | sed 's/\.tsv$//' | xargs -P "$jobs" -I {} bash -c 'batch {}'
if [ "${1:-}" = routes ] && [ "${TSAOT_LOOSE_CONTENTS:-}" = 0 ]; then python3 "$T" --blind "$W"; else python3 "$T" --compare "$W"; fi
