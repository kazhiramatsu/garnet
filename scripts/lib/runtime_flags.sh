#!/usr/bin/env bash
# Shared by native drivers so runtime and generated units use the same settings.
. "$ROOT/scripts/lib/mimalloc_flags.sh" || return 1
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
