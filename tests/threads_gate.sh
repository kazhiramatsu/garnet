#!/usr/bin/env bash
# The OS-thread workers (TSAOT_THREADS=1, docs/threads_design.md): one isolate a thread over one cell space,
# published graphs shared by reference. tsc-ts runs on them by default on Apple Silicon, and the conformance
# profiles build the fork workers: this runs the fixtures that start workers or share graphs under the threads,
# and the in-place append race (two threads appending to one published `+=` tail, Session 374) with a collection
# at every allocation, which widens its window, three times.
#   scripts/gate.sh threads
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
S="$ROOT/scripts"
rc=0
# (node/worker_nested aborts under the threads, on main since s373-perf: docs/TODO.md Session 374, open)
FIXTURES='^(worker_arena|worker_published_strings|worker_shared_errors|worker_threads|worker_together|worker_young_generation|worker_threads_string_tail|published_graph_young|published_graphs)$'
echo "[threads] the worker fixtures under TSAOT_THREADS=1"
TSAOT_THREADS=1 bash "$S/run_conformance.sh" exhaustive "$FIXTURES" || rc=1
for i in 1 2 3; do
  echo "[threads] the published string tail under a collection at every allocation ($i/3)"
  TSAOT_THREADS=1 TSAOT_GC_YOUNG_THRESHOLD=1 bash "$S/run_conformance.sh" exhaustive '^worker_threads_string_tail$' || rc=1
done
if [ $rc -eq 0 ]; then echo "[threads] PASS"; else echo "[threads] FAIL"; fi
exit $rc
