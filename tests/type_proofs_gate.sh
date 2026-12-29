#!/usr/bin/env bash
# A program compiled with what touchstone has proved of its types (TSAOT_TYPE_PROOFS, docs/type_proofs_design.md) prints
# what V8 prints, where a sibling class's instance stands behind a class type; and an answer that is about
# something else is refused. tests/type_proofs/NAME.json is made by scripts/type_proofs_answers.sh.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/scripts/difftest.sh" || exit 1
export DT_EXPORT_FLAGS=--strict
bad=0 n=0
for p in "$ROOT"/tests/type_proofs/${1:-*}.ts; do
  name="$(basename "$p" .ts)"; n=$((n + 1))
  sed "s|\"$name.ts\"|\"dt.ts\"|g" "${p%.ts}.json" > "$ROOT/build/dt_proofs.json"
  got="$(TSAOT_TYPE_PROOFS="$ROOT/build/dt_proofs.json" dt "$name" "$(cat "$p")" 2>&1)"
  case "$got" in "$name "*" OK") ;; *) echo "FAIL $got"; bad=$((bad + 1));; esac
done
one="$ROOT/tests/type_proofs/method_on_sibling" out="$ROOT/build/dt_refused.json"
refused() { # WHAT PATTERN SED: the answer with that change is refused with a message like that
  sed "s|\"method_on_sibling.ts\"|\"$one.ts\"|; $3" "$one.json" > "$ROOT/build/dt_proofs.json"
  if TSAOT_TYPE_PROOFS="$ROOT/build/dt_proofs.json" node "$ROOT/exporter/exporter.js" --strict "$one.ts" "$out" "$out.l" > "$out.log" 2>&1 || ! grep -q "$2" "$out.log"; then echo "FAIL $1 is not refused: $(head -1 "$out.log")"; bad=$((bad + 1)); fi
}
refused "another format" "is in the format" 's|touchstone check 1|touchstone check 2|'
refused "an answer for callers that keep to their types" "made with --library" 's|"library":false|"library":true|'
refused "an answer for a program with tests" "made with --tested-casts" 's|"tested":false|"tested":true|'
refused "no answer" "no answer for" 's|"status":"open"|"status":"cannot tell"|'
refused "an answer for another text" "has changed since" 's|"sha256":"...|"sha256":"000|'
echo "$n programs, $bad failures"; [ "$bad" = 0 ]
