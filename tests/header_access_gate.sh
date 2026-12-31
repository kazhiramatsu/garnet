#!/usr/bin/env bash
# The runtime reads and writes a cell's header (its state byte, its per-kind word, its site ordinal) and an object
# prefix's class word and shape word through their accessors (ts_hdr_*, ts_kw_*, ts_obj_cls, ts_shape_*:
# runtime/ts_rt.h), never through the fields:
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
    echo "[header-access] FAIL: $f ($*) does not compile with the header's fields hidden:" >&2
    printf '%s\n' "$out" | grep 'error:' | head -10 >&2
    fail=1
  fi
}
# (the isolates' accessor is Darwin arm64's own register there, a thread-local elsewhere: scripts/lib/runtime_flags.sh)
ISO=1; if [ "$(uname -s)" = Darwin ] && [ "$(uname -m)" = arm64 ]; then ISO=3; fi
for defs in "-DTS_ISO_MODE=0" "-DTS_ISO_MODE=$ISO" "-DTS_ISO_MODE=0 -DTSAOT_RT_STATS" "-DTS_ISO_MODE=0 -DTSAOT_STACK_CHECK"; do
  # shellcheck disable=SC2086
  check ts_rt.c -DTSAOT_ENABLE_FETCH=1 $defs
done
check ts_rt_test.c -DTSAOT_ENABLE_FETCH=1
check ts_worker_gc_test.c -DTS_ISO_MODE=1 -DTSAOT_ENABLE_FETCH=1
check ts_sc_test.c -DTSAOT_STACK_CHECK -DTSAOT_ENABLE_FETCH=1
# (the GC stress's own test includes the runtime)
if ! out="$("$CC_CHECK" -fsyntax-only -ferror-limit=20 -DTS_HDR_ACCESSORS_ONLY -fsanitize=address "$ROOT/tests/lazy_async_finalize.c" 2>&1)"; then
  echo "[header-access] FAIL: tests/lazy_async_finalize.c does not compile with the fields hidden:" >&2
  printf '%s\n' "$out" | grep 'error:' | head -10 >&2
  fail=1
fi
# a static cell's header by TS_HDR_STATIC_INIT, not by position (the frozen emitter's templates keep theirs until
# the layout changes: the minimal fix the frozen-source rule allows comes with it)
if grep -nE '\{\{? *TS_KIND_[A-Z_]+ *,' "$ROOT"/runtime/*.c "$ROOT"/runtime/*.h "$ROOT"/runtime/regexp/*.c "$ROOT/analyzer/src/emit_c.rs" >&2; then
  echo "[header-access] FAIL: a positional header initializer (use TS_HDR_STATIC_INIT)" >&2
  fail=1
fi
[ "$fail" = 0 ] || exit 1
echo "[header-access] PASS: the runtime reads the header, the class word and the shape word through the accessors alone"
