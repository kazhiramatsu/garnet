# The entry for upstream's current tsc-ts

The benchmark measures tsc-ts at `c002e8e` with the patches of `../patches`. This directory is the garnet
entry for the sources upstream has now (Session 372: `8c3ea91`, version 0.2.0, TypeScript 7.1.1-rc), to
measure what upstream did since: result sharing between checker threads (`shared-results.ts`), the library
pre-phase, the deterministic schedule.

    git -C build/tsc-ts fetch origin
    git -C build/tsc-ts worktree add --detach "$PWD/build/tsc-ts-up" origin/main
    TSAOT_TSC_TS_ENTRY="$PWD/benchmarks/tsc_ts_native/upstream" TSAOT_TSC_TS_PATCHES=0 TSAOT_PGO=off \
      TSAOT_UNITS_JOBS=3 TSAOT_NATIVE_CC='cc -O2 -gline-tables-only -fomit-frame-pointer' \
      scripts/build_tsc_ts_native.sh build/tsc-ts-up build/up-plain

`TSAOT_PGO=off`: the default training command passes `--fast`, an option of our patches. The entry calls
upstream's `runEntry` with garnet's workers (parse threads shared, checkers with a young budget their run
fits in). `@scriptc/experimental`'s `LifetimeRegion` is a pass-through (the API server's), `Int32` a number.

Against tsrs, lined up (the same libraries, plain builds, the same shapes of a run): `scripts/tsc_ts_vs_tsrs.py
--tsc-ts up=build/up-plain/tsc-ts --static up`. The build reads its libraries from `TSC_TS_LIB_DIR`; the script
gives it the directory tsrs embeds its own from (TypeScript 7.1.0-beta's), which is what makes the two report the
same diagnostics on the compiler project and playwright.
