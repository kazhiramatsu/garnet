#!/usr/bin/env python3
"""Write the entry that builds unmodified upstream tsc-ts with Garnet (README.md, "Performance": "Garnet, upstream").

    python3 scripts/tsc_ts_upstream_entry.py <out dir>
    TSAOT_TSC_TS_ENTRY=<out dir> TSAOT_THREADS=1 TSAOT_TSC_TS_PATCHES=0 \
      scripts/build_tsc_ts_native.sh <upstream tsc-ts checkout> <build dir>

The entry is benchmarks/tsc_ts_native/upstream without its one reference to the patch series: the `check-wait`
threads, which upstream's ThreadData does not have, so the entry would not type-check against upstream's sources.
`TSAOT_THREADS=1` is needed because build_tsc_ts_native.sh asks for OS threads for the benchmark's own entry
directory only: a copy is built with fork workers otherwise.
"""
import os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY = os.path.join(ROOT, "benchmarks/tsc_ts_native/upstream")
PATCHED = """  if (data.kind === 'check' || data.kind === 'check-wait') {
    if (data.kind === 'check-wait') {
      checkerBudgetMb = budgetForChars(data.totalChars);
    } else {
"""
UPSTREAM = """  if (data.kind === 'check') {
    {
      // (upstream's ThreadData has no 'check-wait' threads: scripts/tsc_ts_upstream_entry.py)
"""


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    out = sys.argv[1]
    if os.path.exists(out):
        sys.exit(f"{out} exists: give a new directory")
    os.makedirs(out)
    shutil.copytree(os.path.join(ENTRY, "garnet"), os.path.join(out, "garnet"))
    shutil.copy(os.path.join(ENTRY, "tsconfig.json"), out)
    main_ts = os.path.join(out, "garnet/main.ts")
    text = open(main_ts).read()
    if text.count(PATCHED) != 1:
        sys.exit("the entry's check-wait branch is not where this script expects it: update the script")
    open(main_ts, "w").write(text.replace(PATCHED, UPSTREAM))
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
