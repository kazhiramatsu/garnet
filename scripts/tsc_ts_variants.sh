#!/usr/bin/env bash
# Builds of tsc-ts (upstream's entry, plain: no profile) that differ in one setting each, one after
# another at three jobs and low priority, for an A/B with scripts/tsc_ts_ab.py:
#
#   scripts/tsc_ts_variants.sh <name>[:ENV=VALUE[;ENV=VALUE...]] ...
#   scripts/tsc_ts_variants.sh up-base: 'up-max30:TSAOT_ENTRY_SPLIT_MAX=30' \
#       'up-imp:TSAOT_LDLIBS=-Wl,-mllvm,-import-instr-limit=400'
#
# Each is built into build/<name> (kept if it exists) with the analyzer, exporter and runtime as they
# are when its build starts, and its log in build/<name>.log. The settings are the analyzer's knobs
# (TSAOT_...), TSAOT_LDLIBS for the link, TSAOT_NATIVE_CC for the units' compile command.
#
# Do not rebuild the analyzer, the exporter or the runtime while this runs (a build reads them in
# its first 90 seconds, and the units include ts_rt.h for as long as they compile). A variant whose
# link passes LLVM options has a ThinLTO cache of its own (scripts/lib/units.sh), so its objects are
# its own; the compiled units are shared through the unit cache as always.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
CHECKOUT="${TSC_TS_CHECKOUT:-build/tsc-ts-up}"
[[ $# -ge 1 ]] || { sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
for spec in "$@"; do
  name="${spec%%:*}"
  envs=""; [[ "$spec" == *:* ]] && envs="${spec#*:}"
  if [[ -e "build/$name" ]]; then echo "exists: build/$name"; continue; fi
  start=$(date +%s)
  (
    IFS=';' read -r -a kv <<< "$envs"
    for e in ${kv[@]+"${kv[@]}"}; do [[ -n "$e" ]] && export "$e"; done
    TSAOT_TSC_TS_ENTRY="$ROOT/benchmarks/tsc_ts_native/upstream" TSAOT_PGO=off TSAOT_UNITS_JOBS="${TSAOT_UNITS_JOBS:-3}" \
      TSAOT_NATIVE_CC="${TSAOT_NATIVE_CC:-cc -O2 -gline-tables-only -fomit-frame-pointer}" \
      nice -n 12 perl -e 'alarm 1800; exec @ARGV' scripts/build_tsc_ts_native.sh "$CHECKOUT" "build/$name" > "build/$name.log" 2>&1
  )
  rc=$?
  size=$(stat -f %z "build/$name/tsc-ts" 2>/dev/null || stat -c %s "build/$name/tsc-ts" 2>/dev/null || echo "no binary")
  echo "$name rc=$rc $(( $(date +%s) - start )) s $size bytes"
done
