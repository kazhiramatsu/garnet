#!/usr/bin/env bash
# run.sh [file.ts...]: the lifetime attacks on transient arrays (docs/transient_arrays_design.md) against V8: plain, under
# TSAOT_TRANSIENT_CHECK=1, with a collection every few cells, protected. All files beside it by default.
# protocols.ts differs from V8 with the pass off as well (Array.prototype with accessor elements): what it is for is
# that the pass changes nothing, which this compares.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"; cd "$ROOT" || exit 2
L=$ROOT/build/transient; mkdir -p "$L"; CC="clang -O2"
. scripts/lib/regexp_link_flags.sh; . scripts/lib/generated_c_flags.sh
$CC -g -c runtime/ts_rt.c -Iruntime -o "$L/rt.o" || exit 1
[ $# -gt 0 ] || set -- tests/transient_arrays/*.ts
fail=0
link(){ tsaot_prepare_regexp_objs "$1" "$L"; tsaot_prepare_unicode_objs "$1" "$L"; tsaot_prepare_fetch_runtime "$1" "$L" "$L/rt.o"
  $CC $(tsaot_generated_stack_flags "$CC") -g "$1" "$TSAOT_FETCH_RT_OBJ_ARG" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm $TSAOT_FETCH_LDLIBS -o "$2" 2> "$2.cc"; }
for f in "$@"; do
  n=$(basename "$f" .ts); O=$L/$n; mkdir -p "$O"; F=$(cd "$(dirname "$f")" && pwd)/$n.ts
  node -e "const ts=require('$ROOT/exporter/node_modules/typescript'),fs=require('fs');fs.writeFileSync('$O/$n.mjs',ts.transpileModule(fs.readFileSync('$F','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText)"
  node "$O/$n.mjs" > "$O/want.txt" 2>&1
  (cd "$O" && node "$ROOT/exporter/exporter.js" "$F" "$O/$n.json" "$O/$n.lab" > "$O/$n.exp" 2>&1) || { echo "$n: EXPORT"; tail -3 "$O/$n.exp"; fail=1; continue; }
  TSAOT_TRANSIENT_STRICT=1 analyzer/target/release/tsaot "$O/$n.json" emit > "$O/$n.c" 2> "$O/$n.err" || { echo "$n: EMIT"; tail -3 "$O/$n.err"; fail=1; continue; }
  TSAOT_TRANSIENT_ARRAYS=0 analyzer/target/release/tsaot "$O/$n.json" emit > "$O/off.c" 2> /dev/null
  link "$O/$n.c" "$O/$n" && link "$O/off.c" "$O/off" || { echo "$n: LINK"; grep -i error "$O"/*.cc | head -3; fail=1; continue; }
  "$O/off" > "$O/off.txt" 2>&1; note=""; cmp -s "$O/want.txt" "$O/off.txt" || { note=" (differs from V8 without the pass)"; cp "$O/off.txt" "$O/want.txt"; }
  printf '%s%s:' "$n" "$note"
  for e in "A=1" "TSAOT_TRANSIENT_CHECK=1" "TSAOT_TRANSIENT_CHECK=1 TSAOT_GC_YOUNG_THRESHOLD=7" "TSAOT_GC_YOUNG_THRESHOLD=1" "TSAOT_GC_PROTECT=1"; do
    env $e perl -e 'alarm 100; exec @ARGV' "$O/$n" > "$O/out.txt" 2>&1; rc=$?
    if cmp -s "$O/want.txt" "$O/out.txt"; then printf ' ok'; else printf ' [%s: rc %s, differs]' "$e" "$rc"; fail=1; fi
  done
  echo
done
exit $fail
