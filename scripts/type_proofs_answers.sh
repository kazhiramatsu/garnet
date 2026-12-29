#!/usr/bin/env bash
# scripts/type_proofs_answers.sh TOUCHSTONE [NAME...]: asks a touchstone checkout for the answers that
# tests/type_proofs_gate.sh compiles with (tests/type_proofs/NAME.json), without what garnet does not read.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; T="$1"; shift
cd "$ROOT/tests/type_proofs"; OUT="$(mktemp)"; trap 'rm -f "$OUT"' EXIT
for f in "${@:-*.ts}"; do for p in ${f%.ts}.ts; do
  node --no-warnings "$T/src/cli.ts" check --json "$p" > "$OUT" || [ $? = 1 ]
  node -e '
    const [a] = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    a.file = process.argv[2];
    a.goals = a.goals.map(({ at, kind, name, verdict }) => ({ at, kind, name, verdict })).filter((g) => ["this", "parameter", "variable", "receiver"].includes(g.kind));
    const { goals, ...rest } = a;
    console.log(`[${JSON.stringify(rest).slice(0, -1)},"goals":[\n${goals.map((g) => JSON.stringify(g)).join(",\n")}\n]}]`);
  ' "$OUT" "$p" > "${p%.ts}.json"
done; done
