#!/usr/bin/env bash
# A large program does not follow what an `any` gives its numbers through all of it: a value that is no number is a
# TypeError where it enters a place typed number (docs/absent_numbers_design.md, "Large programs"). With
# TSAOT_CHECKED_NUMBERS=1 a small program is compiled that way:
#   1. the programs whose numbers can only be missing (numbers/absent_*.ts) print what V8 prints;
#   2. those whose numbers are strings, null, booleans (numbers/lie_*.ts, tests/lying_types) print what V8 prints up to
#      a TypeError that says what was found, never another value.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2
. scripts/difftest.sh || exit 2
export TSAOT_CHECKED_NUMBERS=1 DT_EXPORT_FLAGS=--strict
bad=0 same=0 loud=0
TSAOT_CONF_STRICT=1 bash scripts/run_conformance.sh exhaustive absent_ || bad=1
for f in tests/conformance/exhaustive/numbers/lie_*.ts tests/lying_types/*.ts; do
  n="$(basename "$f" .ts)"; got="$(dt "$n" "$(cat "$f")" 2>&1)"
  case "$got" in
    *" OK") same=$((same + 1)) ;;
    *) verdict="$(python3 -c '
import re, sys
t = sys.argv[1]; a = re.search(r"aot =\[(.*)\]$", t, re.M); b = re.search(r"node=\[(.*)\]$", t, re.M)
if not a or not b: print("no output"); sys.exit()
x, y = a[1].split("|"), b[1].split("|"); i = next((i for i, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
print("loud" if i < len(x) and ("TypeError" in x[i] or "of another class" in x[i]) else f"line {i + 1}: {x[i] if i < len(x) else None} where V8 has {y[i] if i < len(y) else None}")' "$got")"
       if [[ "$verdict" == loud ]]; then loud=$((loud + 1)); else echo "[checked-numbers] FAIL: $n: $verdict"; bad=$((bad + 1)); fi ;;
  esac
done
echo "[checked-numbers] $same as V8, $loud a TypeError, $bad wrong"
[[ $bad -eq 0 && $loud -gt 0 ]]
