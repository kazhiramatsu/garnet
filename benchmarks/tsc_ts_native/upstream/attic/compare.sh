#!/usr/bin/env bash
# compare.sh <tsc-ts binary built with flow-memo.patch> [case.ts ...]: each case of flow-memo-cases/ checked with the
# flow memo and with TSC_TS_FLOW_MEMO=0: the diagnostics, the exit status and the counts of --extendedDiagnostics.
# The lib directory is TSC_TS_LIB_DIR. Exit status 1 when a case differs.
set -u
bin=$1; shift
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ $# -gt 0 ]] || set -- "$here"/flow-memo-cases/t*.ts
differ=0
for f in "$@"; do
  run() { env TSC_TS_CACHE=0 "$@" "$bin" --noEmit --pretty false --strict --target es2022 --module esnext --skipLibCheck --singleThreaded --extendedDiagnostics "$f" 2>&1 | grep -E 'error TS|^(Types|Symbols|Instantiations):'; echo "exit ${PIPESTATUS[0]}"; }
  on="$(run env)"; off="$(run env TSC_TS_FLOW_MEMO=0)"
  if [[ "$on" == "$off" ]]; then echo "same   $(basename "$f")"; else echo "DIFFER $(basename "$f")"; diff <(echo "$off") <(echo "$on") | sed 's/^/    /'; differ=1; fi
done
exit $differ
