#!/usr/bin/env bash
# The hosted run of a commit (.github/workflows/ci.yml, docs/hosted_ci.md): the heavy gates run on GitHub's
# runners at every push, this reads what they said.
#
#   scripts/hosted_ci.sh status [commit]    the run that covers the commit (default HEAD), its jobs
#   scripts/hosted_ci.sh wait [commit]      the same when the run has finished; exit status 0 = green
#   scripts/hosted_ci.sh logs [commit]      the output of the covering run's failed steps
#   scripts/hosted_ci.sh rerun [commit]     run the covering run's failed jobs again (a runner's failure, not the code's)
#   scripts/hosted_ci.sh run [suite...]     start a run by hand on the current branch as pushed (default: all)
#   scripts/hosted_ci.sh suites             the suites and their commands (scripts/ci_suites.tsv)
#
# The run that covers a commit is its own, or its nearest ancestor's when nothing but documentation changed
# since: a push of documentation alone starts no run (the workflow's paths-ignore, repeated in docs_only below).
# A run started by hand is listed and never covers a commit: it may be a part of the suites.
#
# HOSTED_LOG_LINES=N   lines of each failed job that `logs` and a failed `wait` print (default 120)
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
WORKFLOW=ci.yml
die() { echo "[hosted] $*" >&2; exit 2; }

command -v gh > /dev/null || die "the GitHub CLI (gh) is not installed"
remote="$(git remote get-url origin 2>/dev/null)" || die "no remote named origin"
REPO="$(printf '%s\n' "$remote" | sed -E 's#^(git@github\.com:|ssh://git@github\.com/|https://([^@/]+@)?github\.com/)##; s#\.git$##')"
[[ "$REPO" == */* && "$REPO" != *:* ]] || die "origin is not a GitHub repository: $remote"
# gh may hold several accounts: the one named like the repository's owner is the one that can read its runs' logs
if [ -z "${GH_TOKEN:-}" ]; then
  token="$(gh auth token --user "${REPO%%/*}" 2>/dev/null)" && [ -n "$token" ] && export GH_TOKEN="$token"
  unset token
fi

# every path changed between two commits is documentation (the workflow's paths-ignore)
docs_only() { # <from> <to>
  local f
  while IFS= read -r f; do
    case "$f" in docs/*|*.md|LICENSE) ;; *) return 1 ;; esac
  done < <(git diff --name-only "$1" "$2")
  return 0
}

# the newest run that tested a commit: "<id> <status> <conclusion> <url>". Three kinds of run test nothing and are
# passed over: one started by hand (it may be a part of the suites), one of a pull request of a branch of this
# repository (the workflow skips it: the branch's push is its run), and one whose plan found the commit green already
# (a fast-forward of main, a second branch at the commit: its suites are skipped, the green run is an older one).
# When every run of the commit is of the last kind, the newest of them is the answer.
run_of() { # <sha>
  local id status conclusion url deferred=""
  while read -r id status conclusion url; do
    [ -n "$id" ] || continue
    if [ "$conclusion" = success ] && [ "$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100&filter=latest" \
         --jq '[.jobs[] | select(.name | startswith("build"))][0].conclusion // "-"' 2>/dev/null)" = skipped ]; then
      [ -n "$deferred" ] || deferred="$id $status $conclusion $url"
      continue
    fi
    echo "$id $status $conclusion $url"
    return 0
  done < <(gh api "repos/$REPO/actions/workflows/$WORKFLOW/runs?head_sha=$1&per_page=30" \
    --jq '[.workflow_runs[] | select(.event != "workflow_dispatch"
                                     and (.event != "pull_request" or .head_repository.full_name != .repository.full_name))]
          | sort_by(.created_at) | reverse | .[] | "\(.id) \(.status) \(.conclusion // "-") \(.html_url)"' 2>/dev/null)
  [ -n "$deferred" ] && echo "$deferred"
  return 0
}

# sets RUN_ID, RUN_STATUS, RUN_CONCLUSION, RUN_URL, RUN_SHA for the run that covers <sha>; 1 when there is none
covering_run() { # <sha>
  local sha="$1" anc line n=0
  while IFS= read -r anc; do
    n=$((n + 1))
    if [ "$anc" != "$sha" ] && ! docs_only "$anc" "$sha"; then return 1; fi
    line="$(run_of "$anc")"
    if [ -n "$line" ]; then
      read -r RUN_ID RUN_STATUS RUN_CONCLUSION RUN_URL <<< "$line"
      RUN_SHA="$anc"
      return 0
    fi
    [ "$n" -ge 20 ] && return 1
  done < <(git rev-list --first-parent -n 20 "$sha")
  return 1
}

jobs_table() { # <run id>
  gh api "repos/$REPO/actions/runs/$1/jobs?per_page=100&filter=latest" --jq '.jobs[] | [.name, .status, (.conclusion // "-"), (.started_at // ""), (.completed_at // "")] | @tsv' 2>/dev/null |
    python3 -B -c '
import sys, datetime, signal
signal.signal(signal.SIGPIPE, signal.SIG_DFL)   # (read by `head`: end quietly)
def t(s):
    return datetime.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ") if s else None
for line in sys.stdin:
    name, status, conclusion, start, end = (line.rstrip("\n").split("\t") + [""] * 5)[:5]
    took = ""
    if t(start) and t(end) and conclusion != "skipped":
        s = int((t(end) - t(start)).total_seconds())
        took = "%dm%02ds" % (s // 60, s % 60)
    print("  %-26s %-12s %s" % (name, conclusion if status == "completed" else status, took))
'
}

describe() { # <sha>: one line for the covering run
  local sha="$1" what
  if [ "$RUN_SHA" = "$sha" ]; then what="the run of this commit"
  else what="the run of ${RUN_SHA:0:7}; only documentation changed since"; fi
  # (a run with jobs waiting for a runner says "queued" while others run: it is running either way)
  local verdict="running"
  [ "$RUN_STATUS" = completed ] && verdict="$RUN_CONCLUSION"
  echo "[hosted] ${sha:0:7}: $verdict  $RUN_URL  ($what)"
}

no_run() { # <sha>
  local sha="$1"
  if [ -z "$(git branch -r --contains "$sha" 2>/dev/null)" ]; then
    echo "[hosted] ${sha:0:7}: no run, the commit is not pushed"
  else
    echo "[hosted] ${sha:0:7}: no run covers it (not started yet, a branch under attic/, or a run by hand only)"
  fi
}

# the end of each failed job's failing step (a job's log is there when the job ends, the run's only when the run does)
failed_logs() { # <run id>
  local lines="${HOSTED_LOG_LINES:-120}" id name
  while IFS=$'\t' read -r id name; do
    [ -n "$id" ] || continue
    gh api "repos/$REPO/actions/jobs/$id/logs" 2>/dev/null |
      python3 -B -c '
import sys, re, signal
signal.signal(signal.SIGPIPE, signal.SIG_DFL)
keep, name = int(sys.argv[1]), sys.argv[2]
rows = [re.sub(r"^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?", "", line.rstrip("\n")) for line in sys.stdin]
# the failing step ends at the first error annotation; what follows is the cleanup of the job
end = next((i + 1 for i, row in enumerate(rows) if row.startswith("##[error]")), len(rows))
rows = [re.sub(r"\x1b\[[0-9;]*m", "", row) for row in rows[max(0, end - keep):end]]
print("===== %s (the last %d lines of its failing step) =====" % (name, len(rows)))
print("\n".join(rows))
' "$lines" "$name"
  done < <(gh api "repos/$REPO/actions/runs/$1/jobs?per_page=100&filter=latest" \
             --jq '.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out") | [.id, .name] | @tsv' 2>/dev/null)
}

cmd="${1:-status}"; shift 2>/dev/null || true
case "$cmd" in
  status|wait|logs|rerun)
    sha="$(git rev-parse --verify --quiet "${1:-HEAD}^{commit}")" || die "not a commit: ${1:-HEAD}"
    ;;
esac
case "$cmd" in
  status)
    if ! covering_run "$sha"; then no_run "$sha"; exit 1; fi
    describe "$sha"
    jobs_table "$RUN_ID"
    by_hand="$(gh api "repos/$REPO/actions/workflows/$WORKFLOW/runs?head_sha=$RUN_SHA&event=workflow_dispatch&per_page=10" \
      --jq '.workflow_runs[] | "  by hand: \(if .status == "completed" then .conclusion else .status end)  \(.html_url)"' 2>/dev/null)"
    [ -n "$by_hand" ] && printf '%s\n' "$by_hand"
    [ "$RUN_STATUS" = completed ] && [ "$RUN_CONCLUSION" = success ]
    ;;
  wait)
    # a run appears a few seconds after its push
    tries=0
    until covering_run "$sha"; do
      tries=$((tries + 1))
      if [ "$tries" -ge 8 ]; then no_run "$sha"; exit 1; fi
      sleep 15
    done
    describe "$sha"
    seen=""
    while [ "$RUN_STATUS" != completed ]; do
      sleep 30
      line="$(gh api "repos/$REPO/actions/runs/$RUN_ID" --jq '"\(.status) \(.conclusion // "-")"' 2>/dev/null)" || continue
      read -r RUN_STATUS RUN_CONCLUSION <<< "$line"
      now="$(jobs_table "$RUN_ID" | awk '$2 != "queued" && $2 != "in_progress" && $2 != "waiting" && $2 != "pending"' | tr -s ' ' | sort)"
      if [ "$now" != "$seen" ]; then
        new="$(comm -13 <(printf '%s\n' "$seen") <(printf '%s\n' "$now") | sed 's/^ */  /')"
        [ -n "$new" ] && printf '%s  %s\n' "$(date +%H:%M:%S)" "$(printf '%s' "$new" | tr '\n' ';' | tr -s ' ')"
        seen="$now"
      fi
    done
    describe "$sha"
    jobs_table "$RUN_ID"
    if [ "$RUN_CONCLUSION" != success ]; then failed_logs "$RUN_ID"; exit 1; fi
    ;;
  logs)
    if ! covering_run "$sha"; then no_run "$sha"; exit 1; fi
    describe "$sha"
    failed_logs "$RUN_ID"
    ;;
  rerun)
    if ! covering_run "$sha"; then no_run "$sha"; exit 1; fi
    gh run rerun "$RUN_ID" --repo "$REPO" --failed && echo "[hosted] the failed jobs of $RUN_URL run again"
    ;;
  run)
    branch="$(git symbolic-ref --quiet --short HEAD)" || die "not on a branch"
    git rev-parse --verify --quiet "origin/$branch" > /dev/null || die "the branch $branch is not pushed"
    suites="${*:-all}"
    gh workflow run "$WORKFLOW" --repo "$REPO" --ref "$branch" -f suites="$suites" &&
      echo "[hosted] started by hand on $branch ($(git rev-parse --short "origin/$branch")): $suites"
    ;;
  suites)
    grep -v '^#' "$ROOT/scripts/ci_suites.tsv" | awk -F'\t' 'NF { printf "%-18s %-16s %4s min  %s\n", $1, $2, $3, $4 }'
    ;;
  help|-h|--help) sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' ;;
  *) die "unknown command '$cmd' (status, wait, logs, rerun, run, suites)" ;;
esac
