#!/usr/bin/env bash
# Shared by native drivers so runtime and generated units use the same settings.
. "$ROOT/scripts/lib/mimalloc_flags.sh" || return 1
# Apple's clang splits cold code out of a function, and takes a whole function for cold when one unlikely test of it
# leads straight to its return (`if (unlikely(!p)) return 0; return *p;`): 200 functions of the runtime, the collector's
# and the allocation of an object among them, were compiled for size (docs/c_for_the_compiler_design.md).
if [[ "$(uname -s)" == Darwin && "${TSAOT_SPLIT_COLD:-0}" != 1 && "$CC" != *split-cold-code* ]] &&
   $CC -Xclang -fno-split-cold-code -x c -c /dev/null -o /dev/null 2>/dev/null; then
  CC="$CC -Xclang -fno-split-cold-code"
fi
if [[ "${TSAOT_RT_OBJ_PTR:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_RT_OBJ_PTR=0"
fi
if [[ "${TSAOT_SELECTOR_PAIRS:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_SELECTOR_PAIRS=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_SELECTOR_PAIRS=0"; fi
fi
if [[ "${TSAOT_NUM_NONNAN:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_NUM_NONNAN=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_NUM_NONNAN=0"; fi
fi
if [[ "${TSAOT_COLD_PATHS:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_COLD_PATHS=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_COLD_PATHS=0"; fi
fi
if [[ "${TSAOT_PIC_STORE_FAST:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_PIC_STORE_FAST=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_PIC_STORE_FAST=0"; fi
fi
if [[ "${TSAOT_TYPED_TRUTHY:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_TYPED_TRUTHY=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_TYPED_TRUTHY=0"; fi
fi
if [[ "${TSAOT_NONHEAP_BARRIER:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_NONHEAP_BARRIER=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_NONHEAP_BARRIER=0"; fi
fi
# The array layout is shared by the runtime and generated allocation sites.
if [[ "${TSAOT_COMPACT_ARRAYS:-1}" == 0 ]]; then
  CC="$CC -DTSAOT_COMPACT_ARRAYS=0"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTSAOT_COMPACT_ARRAYS=0"; fi
fi
# OS-thread isolate workers (docs/threads_design.md): TSAOT_THREADS=1 selects
# TS_ISO_MODE (3 on Darwin arm64, 1 elsewhere) and enables per-isolate C emission.
if [[ "${TSAOT_THREADS:-0}" == "1" ]]; then
  export TSAOT_ISOLATE=1
  if [[ -z "${TSAOT_ISO_MODE:-}" ]]; then
    if [[ "$(uname -s)" == "Darwin" && "$(uname -m)" == "arm64" ]]; then
      TSAOT_ISO_MODE=3
    else
      TSAOT_ISO_MODE=1
    fi
  fi
  CC="$CC -DTS_ISO_MODE=$TSAOT_ISO_MODE"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTS_ISO_MODE=$TSAOT_ISO_MODE"; fi
elif [[ -n "${TSAOT_ISO_MODE:-}" && "${TSAOT_ISO_MODE}" != "0" ]]; then
  CC="$CC -DTS_ISO_MODE=$TSAOT_ISO_MODE"
  if [[ -n "${GEN_CC:-}" ]]; then GEN_CC="$GEN_CC -DTS_ISO_MODE=$TSAOT_ISO_MODE"; fi
fi
