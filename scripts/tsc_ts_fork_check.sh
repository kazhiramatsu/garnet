#!/usr/bin/env bash
# Whether the tsc-ts patches of an entry and the fork's pinned commit are the same program: the patches applied to
# the base revision (as scripts/build_tsc_ts_native.sh applies them) against the pinned commit's packages/tsc-ts/src.
# While both are kept (benchmarks/tsc_ts_native/upstream/README.md, "The fork"), a change to one goes to the other.
#   scripts/tsc_ts_fork_check.sh [fork clone, default build/tsc-ts-fork] [entry, default benchmarks/tsc_ts_native/upstream]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FORK="$(cd "${1:-$ROOT/build/tsc-ts-fork}" && pwd)"
ENTRY="$(cd "${2:-$ROOT/benchmarks/tsc_ts_native/upstream}" && pwd)"
PIN="$ENTRY/fork.pin"
test -f "$PIN" || { echo "no $PIN" >&2; exit 2; }
BASE="$(sed -n 's/^base=//p' "$PIN")"
COMMIT="$(sed -n 's/^commit=//p' "$PIN")"
git -C "$FORK" cat-file -e "$COMMIT^{commit}" 2>/dev/null || { echo "the fork clone $FORK has no commit $COMMIT (git -C $FORK fetch origin)" >&2; exit 1; }
git -C "$FORK" cat-file -e "$BASE^{commit}" 2>/dev/null || { echo "the fork clone $FORK has no base $BASE" >&2; exit 1; }
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
mkdir -p "$W/patched" "$W/pinned"
git -C "$FORK" archive "$BASE" packages/tsc-ts/src | tar -x -C "$W/patched"
git -C "$FORK" archive "$COMMIT" packages/tsc-ts/src | tar -x -C "$W/pinned"
n=0
for p in "$ENTRY"/patches/*.patch; do
  [[ -e "$p" ]] || continue
  if ! patch --no-backup-if-mismatch -p1 -s -N -d "$W/patched" < "$p" > "$W/patch.log" 2>&1; then
    echo "[fork-check] FAIL: $(basename "$p") does not apply to the base"; cat "$W/patch.log"; exit 1
  fi
  n=$((n + 1))
done
if diff -r -q "$W/patched/packages/tsc-ts/src" "$W/pinned/packages/tsc-ts/src" > "$W/diff.txt"; then
  echo "[fork-check] PASS: the $n patches on ${BASE:0:12} are the fork's ${COMMIT:0:12}"
else
  echo "[fork-check] FAIL: the $n patches on ${BASE:0:12} and the fork's ${COMMIT:0:12} differ:"; head -20 "$W/diff.txt"; exit 1
fi
