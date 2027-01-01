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
export TSAOT_CHECKED_NUMBERS=1
W="$ROOT/build/checked_numbers"; mkdir -p "$W/ir" "$W/js"
bad=0
TSAOT_CONF_STRICT=1 bash scripts/run_conformance.sh exhaustive absent_ || bad=1

: > "$W/list.tsv"; : > "$W/programs.c"
for f in tests/conformance/exhaustive/numbers/lie_*.ts tests/lying_types/*.ts; do printf '%s\t%s\n' "$(basename "$f" .ts)" "$ROOT/$f" >> "$W/list.tsv"; done
# (what an earlier run left under a fixture's name is not taken for this one's)
while IFS=$'\t' read -r n _; do : > "$W/ir/$n.program.json"; : > "$W/js/$n.js"; : > "$W/$n.says"; done < "$W/list.tsv"
node exporter/exporter.js --strict --batch "$W/list.tsv" "$W/ir" > "$W/export.log" 2>&1 &
node exporter/exporter.js --transpile-batch "$W/list.tsv" "$W/js" > "$W/js.log" 2>&1 &
wait
while IFS=$'\t' read -r n _; do [[ -s "$W/ir/$n.program.json" ]] && analyzer/target/release/tsaot "$W/ir/$n.program.json" emit > "$W/$n.c" 2> /dev/null && cat "$W/$n.c" >> "$W/programs.c"; done < "$W/list.tsv"
# The objects that any of them needs are made once, before the programs are linked side by side.
tsaot_prepare_regexp_objs "$W/programs.c" "$ROOT/build" && tsaot_prepare_unicode_objs "$W/programs.c" "$ROOT/build" || exit 2
export W CC RT_OBJ TSAOT_REGEXP_OBJ_ARGS TSAOT_UNICODE_OBJ_ARGS TSAOT_LDLIBS
one() {
  local n="$1"
  [[ -s "$W/ir/$n.program.json" && -s "$W/js/$n.js" ]] || { echo "not exported" > "$W/$n.says"; return; }
  cp "$W/js/$n.js" "$W/$n.mjs"; node "$W/$n.mjs" > "$W/$n.node" 2>&1 < /dev/null
  # shellcheck disable=SC2086
  $CC -O1 -w "$W/$n.c" "$RT_OBJ" $TSAOT_REGEXP_OBJ_ARGS $TSAOT_UNICODE_OBJ_ARGS -Iruntime -lm ${TSAOT_LDLIBS:-} -o "$W/$n.out" 2> "$W/$n.err" || { echo "not compiled" > "$W/$n.says"; return; }
  "$W/$n.out" > "$W/$n.aot" 2>&1 < /dev/null
  python3 - "$W/$n.aot" "$W/$n.node" > "$W/$n.says" <<'PY'
import sys
x, y = (open(p, errors="replace").read().split("\n") for p in sys.argv[1:3])
i = next((i for i, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
if x == y: print("same")
elif i < len(x) and ("TypeError" in x[i] or "of another class" in x[i]): print("loud")
else: print(f"line {i + 1}: {x[i] if i < len(x) else None} where V8 has {y[i] if i < len(y) else None}")
PY
}
export -f one
cut -f1 "$W/list.tsv" | xargs -n 1 -P "${TSAOT_CONF_JOBS:-4}" bash -c 'one "$0"'
same=0 loud=0
while IFS=$'\t' read -r n _; do
  case "$(cat "$W/$n.says")" in
    same) same=$((same + 1)) ;;
    loud) loud=$((loud + 1)) ;;
    *) echo "[checked-numbers] FAIL: $n: $(cat "$W/$n.says")"; bad=$((bad + 1)) ;;
  esac
done < "$W/list.tsv"
echo "[checked-numbers] $same as V8, $loud a TypeError, $bad wrong"
[[ $bad -eq 0 && $loud -gt 0 ]]
