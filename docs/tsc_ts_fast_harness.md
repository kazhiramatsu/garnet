# `tsc-ts --fast` Completion & Verification Harness

> **Retired with its patch (Session 372 (7)).** `--fast` was `0017` of the benchmark's earlier base, which is
> in `benchmarks/tsc_ts_native/patches/retired/` and no longer applied: measured alone it gained nothing on
> the wall clock (upstream's sources already make the members `--lazyMembers` avoids), and the patches it
> stood on and under reported wrong diagnostics outside the corpus. This page and the script describe that
> port as it was; a build without the patch does not have the option.

[`scripts/tsc_ts_fast_harness.py`](../scripts/tsc_ts_fast_harness.py) is the authoritative verification harness and implementation completion guide for porting `tsrs --fast` into Garnet's `tsc-ts`.

All probes are calibrated directly against `tsrs` (`v7.1.0-beta.tsrs3`): every `G1..G5` completion probe passes `5/5` on `tsrs --strict-complete` and reports `[GAP ]` on `tsc-ts` until the corresponding subsystem is implemented.

## Usage

```bash
# Quick contract + fixture + gap status check (~5 s)
python3 scripts/tsc_ts_fast_harness.py build/pgo-stage7/tsc-ts --only cli,fixtures,gaps,checklist

# Full verification + 1T ablation + rotated parallel benchmark vs baseline & tsrs
python3 scripts/tsc_ts_fast_harness.py build/pgo-stage7/tsc-ts \
  --baseline build/pgo-171/tsc-ts \
  --rounds 5 \
  --json /tmp/fast_harness.json

# Full 6,537-file TypeScript 6.0.3 compiler corpus parity + shadow-mode gate
python3 scripts/tsc_ts_fast_harness.py build/pgo-stage7/tsc-ts \
  --only corpus \
  --corpus /Users/hiramatsu/dev/bench-corpora/TypeScript-6.0/tests/cases \
  --corpus-limit -1 \
  --jobs 4

# Strict 100% tsrs --fast completion gate (fails unless all G1..G5 probes also pass)
python3 scripts/tsc_ts_fast_harness.py build/pgo-stage7/tsc-ts --strict-complete
```

## Verification Pillars

| Pillar | Flag (`--only`) | What it verifies | Pass / Completion Gate |
|---|---|---|---|
| 1. CLI & Env Contract | `cli` | `--fast [true\|false]`, `TSC_TS_FAST`, `TSRS_FAST`, `--lazyMembers`, `--noLazyMembers`, per-cache env overrides, CLI-over-env precedence | 12/12 `rc=0`, no `TS5023` |
| 2. Subsystem Fixtures | `fixtures` | Synthetic unit & regression tests for `UnionFrontCache` (short/long/alias/impure), `IndexedAccessCache` (union keys + TS2536), `LazyMappedTable` (#64526 + `joi` template-cycle), `InferWalkMemo` (16+ step + `NoInfer`), `PendingStatesCache` + L1/L5/L6/L10/B2 | 5/5 exact match across 1T default, 1T `--fast`, all-`shadow`, and `--checkers 2 --fast` |
| 3. Shadow Oracle | `shadow` | `TSC_TS_UNION_CACHE=shadow`, `TSC_TS_IA_MEMO=shadow`, `TSC_TS_INFER_MEMO=shadow`, `TSC_TS_LAZY_MEMBERS=1` on real projects (`compiler`, `vue`, `hono`, `zod`, `playwright`) | 0 shadow mismatches, 0 abnormal exits |
| 4. Real-World Parity | `parity` | Deterministic 1T (`default` vs `--fast` vs `--baseline`) + parallel check across all real-world projects | Byte-identical stdout & exit code |
| 5. 1T Instruction & Memory Ablation | `ablation` | `/usr/bin/time -l` retired instructions, cycles, peak RSS for `default`, `lazy_only`, `union_only`, `ia_only`, `infer_only`, `all_fast` (with `tsrs` 1T side-by-side) | No individual feature `>+0.5%` insns; `all_fast` net `<0%` insns on `compiler`/`vue`/`zod`; peak memory `<=+3.5%` |
| 6. Parallel Wall-Time Scorecard | `bench` | Rotated interleaved parallel wall-time rounds (`base_def`, `tsc_def`, `tsc_fast`, `tsrs_def`, `tsrs_fast`) | Quantitative `ms` and `%` distance to `tsrs default` and `tsrs --fast` |
| 7. Remaining Gap Probes (`G1..G5`) | `gaps` | Behavioral probes calibrated 5/5 against `tsrs`: `G1` canonical base-type cycle history, `G2` `--checkerAssignment`, `G3` `TSRS_LAZY_DTS` symbol reduction, `G4` `--checkerCostCache` file write, `G5` `--maxMemory` | Informational by default; hard gate under `--strict-complete` |
| 8. Corpus Gate | `corpus` | TypeScript 6.0.3 compiler corpus (`6,537` cases) default vs `--fast` + all 3 `shadow` modes | 0 diffs, 0 shadow mismatches, 0 abnormal exits |
| 9. Completion Matrix | `checklist` | Prints `X/13` `tsrs --fast` subsystems complete | Tracks progress to `13/13 DONE` |

## Completion Status (`13/13 DONE`)

All **13/13** `tsrs --fast` subsystems are implemented and passing `scripts/tsc_ts_fast_harness.py --strict-complete` (0 shadow errors across all 5 real-world projects and **6,537/6,537** TypeScript 6.0.3 compiler corpus cases, with 1T `--fast` instruction reductions of `-1.35%` on Compiler, `-3.93%` on Vue, and `-3.11%` on Zod):

1. CLI & Env Preset (`--fast`, `TSC_TS_FAST`, `TSRS_FAST`, `--lazyMembers`/`--noLazyMembers`)
2. `UnionFrontCache` (1024-slot short `Int32Array` + 256-slot zero-alloc long table + `shadow`)
3. `IndexedAccessCache` (union-index memo + `errorType` sentinel + O(1) diagnostic purity guard + `shadow`)
4. `InferWalkMemo` (1024-slot zero-alloc direct-mapped `Int32Array` + `shadow`)
5. `LazyMappedTable` (#64526 + mapped no-signatures early return + `somePropertyReducesToNever` skip + template-cycle guard)
6. Lazy Instantiated Members (`PendingInstantiatedMembers` + `PendingStatesCache` `lazyUnaffected` + L1 tuples + L5 cond mapper + L6 prop cache + L10 lazy `getUnmatchedProperty`/`getUnmatchedProperties` + B2 lazy `InferenceContext` mappers)
7. Dual-Mode PGO Training (default + `--fast` in `scripts/build_tsc_ts_native.sh`)
8. Parallel Checkers + Directory Locality + Statement Split + Work Stealing
9. `G1` **Canonical History** (`Checker.canonicalHistory` + `canonicalizeBaseTypeCycles`, base-type cycle order independence)
10. `G2` **`--checkerAssignment go|locality`** explicit static assignment + history override
11. `G3` **Lazy `.d.ts` Member Binding** (`TSRS_LAZY_DTS=0|1`, publish-safe deferred `PropertySignature` materialization)
12. `G4` **Persistent Checker Cost Cache** (`--checkerCostCache <file>`, TSV read/write across parallel & single-threaded runs)
13. `G5` **Memory Cap / Checker Recycling** (`--maxMemory <size>`, wired into `memoryLimit()` and `retirementMemory`)
