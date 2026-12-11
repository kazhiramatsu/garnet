#!/usr/bin/env bash
# Workers the system has no process or no pipe for (Session 372 (7)).
# `Worker.startTogether` forks a starter that forks the workers, so the parent is back after one fork; a worker
# the starter could not fork ended as an exit with code 1 and no 'error', and a program that waits for each
# worker's message or its 'error' (tsc-ts's checkers and parse threads) then ended with status 0 and nothing
# printed, or waited for good. One at a time, `new Worker` throws there. What must hold, with the steps made
# to fail by TSAOT_WORKER_FORK_FAIL (runtime/ts_rt.c, worker_fork_fails):
# - a worker without a process is an 'error' (TypeError: Worker: fork failed) and then an 'exit' with 1, the
#   other workers of its batch run, and the program ends;
# - a batch whose starter cannot be forked, or whose pipes cannot all be made at once, is started one worker
#   at a time and runs as if nothing had happened;
# - a message posted to a worker that never ran is dropped (no SIGPIPE, no abort);
# - `new Worker` alone throws as before.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
SECS=${TSAOT_WORKER_START_SECS:-30}
cat > "$W/together.ts" <<'TS'
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
interface Together { startTogether(workers: readonly Worker[]): void }
if (isMainThread) {
  const n = 4;
  const workers: Worker[] = [];
  const got: string[] = [];
  let ended = 0;
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL(import.meta.url), { workerData: i, start: false } as object);
    w.on("message", (m: number) => { got.push("message " + i + ": " + m); });
    w.on("error", (e: Error) => { got.push("error " + i + ": " + e.name + ": " + e.message); });
    w.on("exit", (code: number) => {
      got.push("exit " + i + ": " + code);
      if (++ended === n) console.log(got.sort().join("\n"));
    });
    w.postMessage(10 * i);   // queued until the start
    workers.push(w);
  }
  (Worker as unknown as Together).startTogether(workers);
  for (const w of workers) w.postMessage(1);   // to a worker that may have no process
} else {
  let sum = workerData as number;
  let seen = 0;
  parentPort!.on("message", (m: number) => {
    sum += m;
    if (++seen === 2) { parentPort!.postMessage(sum); parentPort!.close(); }
  });
}
TS
cat > "$W/alone.ts" <<'TS'
import { Worker, isMainThread, parentPort } from "node:worker_threads";
if (isMainThread) {
  try {
    const w = new Worker(new URL(import.meta.url));
    w.on("message", (m: string) => console.log("message: " + m));
    w.on("exit", (code: number) => console.log("exit: " + code));
  } catch (e) {
    console.log("thrown: " + (e as Error).name + ": " + (e as Error).message);
  }
} else parentPort!.postMessage("ran");
TS
# Messages posted after the starter is done: the ends of a worker without a process are closed by then, and a
# write to its pipe has no reader (SIGPIPE ended the program before it could hear of the worker).
cat > "$W/late.ts" <<'TS'
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
interface Together { startTogether(workers: readonly Worker[]): void }
if (isMainThread) {
  const workers: Worker[] = [];
  const got: string[] = [];
  let ended = 0;
  for (let i = 0; i < 3; i++) {
    const w = new Worker(new URL(import.meta.url), { workerData: i, start: false } as object);
    w.on("message", (m: number) => { got.push("message " + i + ": " + m); });
    w.on("error", (e: Error) => { got.push("error " + i + ": " + e.message); });
    w.on("exit", (code: number) => { got.push("exit " + i + ": " + code); if (++ended === 3) console.log(got.sort().join("\n")); });
    workers.push(w);
  }
  (Worker as unknown as Together).startTogether(workers);
  const until = Date.now() + 300;
  while (Date.now() < until) { /* not back in the loop yet */ }
  for (const w of workers) { w.postMessage(1); w.postMessage(2); }
} else {
  let sum = workerData as number;
  let seen = 0;
  parentPort!.on("message", (m: number) => { sum += m; if (++seen === 2) { parentPort!.postMessage(sum); parentPort!.close(); } });
}
TS
build() { ( cd "$ROOT" && ./garnet --pgo off -o "$W/$1.c" "$W/$1.ts" ) > "$W/$1.build.log" 2>&1 || { echo "[worker-start] FAIL: $1 build"; tail -5 "$W/$1.build.log"; exit 1; }; }
build together
build alone
build late
all_run='exit 0: 0
exit 1: 0
exit 2: 0
exit 3: 0
message 0: 1
message 1: 12
message 2: 23
message 3: 34'
without() { # <i>: worker i has no process
  printf '%s\n' "$all_run" | grep -v "^exit $1: \|^message $1: " | { cat; echo "error $1: TypeError: Worker: fork failed"; echo "exit $1: 1"; } | sort
}
check() { # <label> <TSAOT_WORKER_FORK_FAIL> <program> <expected output>
  local out rc
  out=$(TSAOT_WORKER_FORK_FAIL="$2" perl -e 'alarm shift; exec @ARGV' "$SECS" "$W/$3" 2> "$W/err.txt"); rc=$?
  if [ $rc -ne 0 ] || [ "$out" != "$4" ]; then
    echo "[worker-start] FAIL: $1 (TSAOT_WORKER_FORK_FAIL=$2): rc=$rc (142 is the ${SECS} s watchdog: the program waited for a worker that is not there)"
    echo "--- expected"; echo "$4"; echo "--- got"; echo "$out"; echo "--- stderr"; head -5 "$W/err.txt"
    exit 1
  fi
}
check "a batch as usual" "" together "$(printf '%s\n' "$all_run" | sort)"
check "the starter cannot fork its second worker" "1" together "$(without 1)"
check "the starter cannot fork its first and last workers" "0,3" together "$(without 0 | grep -v "^exit 3: 0\|^message 3: " | { cat; echo "error 3: TypeError: Worker: fork failed"; echo "exit 3: 1"; } | sort)"
check "no process for the starter" "starter" together "$(printf '%s\n' "$all_run" | sort)"
check "no process for the starter, nor for the third worker" "starter,2" together "$(without 2)"
check "not the descriptors for the batch's pipes" "pipes" together "$(printf '%s\n' "$all_run" | sort)"
check "no pipe at all" "pipes,pipe" together "error 0: TypeError: Worker: pipe failed
error 1: TypeError: Worker: pipe failed
error 2: TypeError: Worker: pipe failed
error 3: TypeError: Worker: pipe failed
exit 0: 1
exit 1: 1
exit 2: 1
exit 3: 1"
check "a worker alone" "" alone "message: ran
exit: 0"
check "a worker alone, no process" "0" alone "thrown: TypeError: Worker: fork failed"
check "a worker alone, no pipe" "pipe" alone "thrown: TypeError: Worker: pipe failed"
check "messages to a worker without a process, once its pipe has no reader" "1" late "error 1: Worker: fork failed
exit 0: 0
exit 1: 1
exit 2: 0
message 0: 3
message 2: 5"
check "messages to three workers without a process" "0,1,2" late "error 0: Worker: fork failed
error 1: Worker: fork failed
error 2: Worker: fork failed
exit 0: 1
exit 1: 1
exit 2: 1"
echo "[worker-start] PASS: a worker without a process is an 'error', a batch that cannot be started as one is started one at a time (12 cases)"
