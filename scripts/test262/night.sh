#!/usr/bin/env bash
# night.sh: the full test262 measurement, run quietly (at night): every directory in scope (run.sh's default:
# language, built-ins but Temporal, annexB; staging, intl402 and Temporal are out of scope), chunk by chunk, at
# background priority (macOS: the efficiency cores only and throttled I/O, so the fan stays off) and kept awake by
# caffeinate. It detaches (a session of its own: closing the terminal does not stop it) and returns at once.
#   bash scripts/test262/night.sh --new [subpath...]   start a measurement: the previous build/test262_out is kept
#                                                       as build/test262_out_<date>, so no chunk is skipped on an old log
#   bash scripts/test262/night.sh [subpath...]         go on with the current one: run.sh skips each chunk it has a
#                                                       log for, so the next night goes on where this one stopped
#   bash scripts/test262/night.sh --stop               stop it (the chunk it was in is redone the next time)
# A subpath list (run.sh's arguments) measures those directories only. Progress: build/test262_night.log (a line
# per chunk); the result: build/test262_out/SUMMARY.txt.
# TSAOT_CONF_JOBS (default 5: Kaz, 2026-12-01, for this run on the efficiency cores only, where it keeps the fan off;
# elsewhere the limit is 3). On the efficiency cores a case took 2 to 3 s of a three-job run (the first chunks,
# 2026-12-01: arguments-object 3.0 s, asi 2.0 s; Session 366 had 0.6 s on the performance cores), the three jobs
# keeping about 2.8 of the six cores busy. The watchdog of a test's run is 40 s here (TSAOT_CONF_TIMEOUT; run.sh has
# 20 s).
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT="${TSAOT_T262_OUT:-$ROOT/build/test262_out}"
LOG="${OUT%_out}_night.log"; PIDF="${OUT%_out}_night.pid"
# the pid file names the detached run's session (its pid is its process group's); a pid left by a reboot and taken
# since by another program does not count
running() { [[ -s "$PIDF" ]] && ps -o command= -p "$(cat "$PIDF")" 2>/dev/null | grep -q 'test262/night.sh --body'; }
case "${1:-}" in
  --body)   # the detached part
    shift; echo $$ > "$PIDF"
    caffeinate -ims taskpolicy -c background nice -n 19 bash "$ROOT/scripts/test262/run.sh" "$@" >> "$LOG" 2>&1
    echo "[night] end $(date '+%Y-%m-%d %H:%M'): $(head -2 "$OUT/SUMMARY.txt" 2>/dev/null | tr '\n' ' ')" >> "$LOG"
    rm -f "$PIDF"; exit 0;;
  --stop)
    running || { echo "no measurement is running"; rm -f "$PIDF"; exit 0; }
    pg="$(cat "$PIDF")"; kill -TERM -- "-$pg"
    for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 -- "-$pg" 2>/dev/null || break; sleep 1; done
    kill -KILL -- "-$pg" 2>/dev/null
    rm -f "$PIDF"; echo "[night] stopped $(date '+%Y-%m-%d %H:%M')" | tee -a "$LOG"; exit 0;;
esac
running && { echo "a measurement is running (process group $(cat "$PIDF")): night.sh --stop first" >&2; exit 1; }
if [[ "${1:-}" == "--new" ]]; then
  shift
  if [[ -d "$OUT" ]]; then mv "$OUT" "${OUT}_$(date +%Y%m%d-%H%M)" || exit 1; fi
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
export TSAOT_T262_SRC TSAOT_CONF_JOBS="${TSAOT_CONF_JOBS:-5}" TSAOT_CONF_TIMEOUT="${TSAOT_CONF_TIMEOUT:-40}"
echo "[night] start $(date '+%Y-%m-%d %H:%M') at $(git -C "$ROOT" rev-parse --short HEAD), $TSAOT_CONF_JOBS jobs" >> "$LOG"
nohup perl -MPOSIX -e 'defined(POSIX::setsid()) or die "setsid: $!\n"; exec @ARGV' \
  bash "$ROOT/scripts/test262/night.sh" --body "$@" < /dev/null >> "$LOG" 2>&1 &
echo $! > "$PIDF"   # perl's pid, which setsid makes the session's and exec hands to the body
echo "started (process group $!): progress in $LOG; stop with bash $ROOT/scripts/test262/night.sh --stop"
