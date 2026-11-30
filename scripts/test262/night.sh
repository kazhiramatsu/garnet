#!/usr/bin/env bash
# night.sh: the full test262 measurement, run quietly (at night): every directory in scope (run.sh's default:
# language, built-ins but Temporal, annexB; staging, intl402 and Temporal are out of scope), chunk by chunk, at
# background priority (macOS: the efficiency cores and throttled I/O, so the fan stays down) and kept awake by
# caffeinate. A stopped run resumes where it stopped: run.sh skips each chunk it has a log for, so the next night
# goes on.
#   bash scripts/test262/night.sh --new   start a measurement: the previous build/test262_out is kept as
#                                          build/test262_out_<date>, so no chunk is skipped on an old log
#   bash scripts/test262/night.sh         go on with the current one
# Progress: build/test262_night.log (a line per chunk); the result: build/test262_out/SUMMARY.txt.
# TSAOT_CONF_JOBS (default 3); at three jobs on the performance cores language and built-ins are about four hours
# each, the efficiency cores take longer.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="$ROOT/build/test262_out"
LOG="$ROOT/build/test262_night.log"
if [[ "${1:-}" == "--new" && -d "$OUT" ]]; then
  mv "$OUT" "${OUT}_$(date +%Y%m%d-%H%M)" || exit 1
fi
# the test262 checkout: this checkout's build/, or the main checkout's (a worktree has none of its own)
if [[ -z "${TSAOT_T262_SRC:-}" ]]; then
  TSAOT_T262_SRC="$ROOT/build/test262_src"
  if [[ ! -d "$TSAOT_T262_SRC" ]]; then
    TSAOT_T262_SRC="$(cd "$(git -C "$ROOT" rev-parse --git-common-dir)/.." && pwd)/build/test262_src"
  fi
fi
[[ -d "$TSAOT_T262_SRC/test" ]] || { echo "no test262 checkout at $TSAOT_T262_SRC" >&2; exit 1; }
[[ -x "$ROOT/analyzer/target/release/tsaot" ]] || { echo "build tsaot first: cargo build --release in analyzer/" >&2; exit 1; }
export TSAOT_T262_SRC TSAOT_CONF_JOBS="${TSAOT_CONF_JOBS:-3}"
echo "[night] start $(date '+%Y-%m-%d %H:%M') at $(git -C "$ROOT" rev-parse --short HEAD), $TSAOT_CONF_JOBS jobs" >> "$LOG"
caffeinate -ims taskpolicy -c background nice -n 19 bash "$ROOT/scripts/test262/run.sh" >> "$LOG" 2>&1
echo "[night] end $(date '+%Y-%m-%d %H:%M'): $(head -1 "$OUT/SUMMARY.txt" 2>/dev/null)" >> "$LOG"
