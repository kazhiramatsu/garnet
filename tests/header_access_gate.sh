#!/usr/bin/env bash
# The runtime reads and writes a cell's mark and generation through ts_hdr_mark, ts_hdr_gen and their setters,
# and an object prefix's shape word through the ts_shape_* accessors (runtime/ts_rt.h), never through the fields:
# H3 (docs/cell_header_design.md) puts mark, gen and the shape's bits in one byte, and the accessors are then all
# that has to change. -DTS_HDR_ACCESSORS_ONLY hides the fields' names, and the runtime and its tests must compile
# without them. The Rust emitter writes them through the same accessors; the frozen emitter's templates still name
# the fields, and change with the layout.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CC_CHECK="${TSAOT_GATE_CC:-cc}"
fail=0
check() { # <file> <defines...>
  local f="$1" out
  shift
  if ! out="$("$CC_CHECK" -fsyntax-only -ferror-limit=20 -DTS_HDR_ACCESSORS_ONLY "$@" -I"$ROOT/runtime" "$ROOT/runtime/$f" 2>&1)"; then
    echo "[header-access] FAIL: $f ($*) does not compile with mark, gen and the shape word hidden:" >&2
    printf '%s\n' "$out" | grep 'error:' | head -10 >&2
    fail=1
  fi
}
for defs in "-DTS_ISO_MODE=0" "-DTS_ISO_MODE=3" "-DTS_ISO_MODE=0 -DTSAOT_RT_STATS" "-DTS_ISO_MODE=0 -DTSAOT_STACK_CHECK"; do
  # shellcheck disable=SC2086
  check ts_rt.c -DTSAOT_ENABLE_FETCH=1 $defs
done
check ts_rt_test.c -DTSAOT_ENABLE_FETCH=1
check ts_worker_gc_test.c -DTS_ISO_MODE=1 -DTSAOT_ENABLE_FETCH=1
check ts_sc_test.c -DTSAOT_STACK_CHECK -DTSAOT_ENABLE_FETCH=1
[ "$fail" = 0 ] || exit 1
echo "[header-access] PASS: the runtime reads mark, gen and the shape word through the accessors alone"
