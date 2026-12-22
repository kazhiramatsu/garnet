#!/usr/bin/env bash
# clean_disk.sh: free the disk that nothing uses: worktrees, unit-cache entries and build outputs no one used for a
# while. A listing (the default) changes nothing: it shows what would go and what stays and why, and saves what
# would go as the plan; --apply then removes what the plan lists and nothing else, each item checked again first.
#
# "Used" is what can be seen: a process with a file open in it (its working directory and the programs it runs
# among them), a file written, a build output run or mapped (its access time, which APFS sets at an exec, at an
# mmap and at the first read after a write, not at later reads), a name the repository's files spell (the scripts'
# fixed inputs and outputs, the builds docs/TODO.md points to), an uncommitted change. Whatever shows one of those
# in the last --days days (7) stays.
#
#   worktrees  scripts/clean_worktrees.sh --days N: nothing uncommitted, the commit on a ref, no checkout below it
#              with work, not locked (`git worktree lock` keeps one), not used; its branch stays
#   caches     each tree's build/unit-cache (the main working tree's and every worktree's): the objects (*.o, which
#              a build's hit touches) and the ThinLTO files (lto*/, whose access time the linker sets at a hit) no
#              build used in N days. A units build drops such objects (TSAOT_UNITS_CACHE_DAYS, 7) and its link such
#              LTO files, but only when it ends; this does it now. A cache with a file open (a build) is left alone.
#   builds     each tree's build/ entries that nothing used in N days, unless one is unit-cache, worktree_archive
#              or a worktree, holds a file git tracks, is named in a tree's files (build/NAME or "build", "NAME";
#              build/rt_ names every rt_*), has a .keep file at its top (`touch build/x/.keep` keeps x), holds a
#              git checkout (a clone or a worktree, which this script leaves to you), or holds work git does not
#              have: a note, a patch or an archive (scripts/lib/saved_work.sh: a handoff, a review's proposals)
#
# usage: scripts/clean_disk.sh [--days N] [--only PARTS] [--keep PATH]... [-v]
#        scripts/clean_disk.sh --apply
#   (no option)   list what --apply would remove, and what stays; nothing changes but the plan
#   --days N      how recent a use keeps something (default 7, at least 1)
#   --only PARTS  some of worktrees,caches,builds, comma-separated (default all three)
#   --keep PATH   keep this worktree or build entry too (repeatable)
#   -v            list every build entry (by default: those to remove of 1 MB or more, those to keep of 1 GB or
#                 more, and the rest summed up)
#   --apply       remove what the last listing planned (made within a day), with that listing's options

apply=0; days=7; only=worktrees,caches,builds; verbose=0; keeps=(); listing_opts=0
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) apply=1 ;;
    --days) days=${2:-}; shift; listing_opts=1
            case "$days" in ''|*[!0-9]*) echo "--days needs a number of days" >&2; exit 2 ;; esac
            [ "$days" -ge 1 ] || { echo "--days needs 1 or more" >&2; exit 2; } ;;
    --only) only=${2:-}; shift; listing_opts=1
            [ -n "$only" ] || { echo "--only needs parts" >&2; exit 2; }
            for part in $(printf '%s' "$only" | tr ',' ' '); do
              case "$part" in
                worktrees|caches|builds) ;;
                *) echo "--only: no part '$part' (worktrees, caches, builds)" >&2; exit 2 ;;
              esac
            done ;;
    --keep) { [ -e "${2:-}" ] || [ -L "${2:-}" ]; } || { echo "--keep: nothing at '${2:-}'" >&2; exit 2; }
            keeps+=("$(cd "$(dirname "$2")" && pwd -P)/$(basename "$2")"); shift; listing_opts=1 ;;
    -v) verbose=1 ;;
    -h|--help) sed -n '2,/^$/s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
if [ "$apply" = 1 ] && [ "$listing_opts" = 1 ]; then
  echo "--apply takes the options of the listing that made the plan: list again to change them" >&2; exit 2
fi
command -v lsof >/dev/null || { echo "lsof is needed to see what is in use" >&2; exit 1; }

here=$(pwd -P)
script_dir=$(cd "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null) ||
  { echo "not in a git repository" >&2; exit 1; }
cd "$repo" || exit 1
. "$script_dir/lib/saved_work.sh" || exit 1
plan="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)/clean_disk.plan" || exit 1
tmp=$(mktemp -d "${TMPDIR:-/tmp}/clean_disk.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT

fmt_date() { date -r "$1" '+%Y-%m-%d %H:%M' 2>/dev/null || date -d "@$1" '+%Y-%m-%d %H:%M'; }
human() {   # $1 KiB
  awk -v k="$1" 'BEGIN { if (k >= 1048576) printf "%.1fG", k / 1048576; else if (k >= 1024) printf "%.0fM", k / 1024;
                         else printf "%dK", k }'
}
if stat -c %Y / >/dev/null 2>&1; then stat_fmt=(-c '%X %Y'); else stat_fmt=(-f '%a %m'); fi
avail_kb() { df -Pk "$repo" | awk 'NR == 2 {print $4}'; }

now=$(date +%s)
if [ "$apply" = 1 ]; then
  [ -f "$plan" ] || { echo "no plan: list first (scripts/clean_disk.sh without --apply)" >&2; exit 1; }
  read -r tag made days only < "$plan"
  case "$tag" in clean_disk.plan) ;; *) echo "$plan: not a plan of this script" >&2; exit 1 ;; esac
  case "$made$days" in ''|*[!0-9]*) echo "$plan: not a plan of this script" >&2; exit 1 ;; esac
  [ $((now - made)) -le 86400 ] || { echo "the plan was made $(fmt_date "$made"): list again" >&2; exit 1; }
fi
part() { case ",$only," in *",$1,"*) return 0 ;; esac; return 1; }

# a file whose modification time is the cutoff: a use before it does not count (find -newer, -anewer)
t=$((now - days * 86400))
touch -t "$(date -r "$t" +%Y%m%d%H%M.%S 2>/dev/null || date -d "@$t" +%Y%m%d%H%M.%S)" "$tmp/cutoff" || exit 1

# the worktrees of the repository, the main working tree first
worktrees() { git worktree list --porcelain | sed -n 's/^worktree //p' | while IFS= read -r w; do
  [ -d "$w" ] && (cd "$w" && pwd -P); done; }
worktrees > "$tmp/worktrees"
main_tree=$(head -n 1 "$tmp/worktrees")

# the trees whose build/ is looked at: the main working tree and the worktrees that stay
trees=()
set_trees() {
  local w
  trees=()
  while IFS= read -r w; do
    grep -qxF "$w" "$tmp/gone" 2>/dev/null || trees+=("$w")
  done < <(worktrees)
}
# the names the trees' files spell under build/ (build/NAME, "build", "NAME"; the tracked files and the untracked
# ones, not the ignored): the scripts' fixed inputs and outputs, and the builds the logs point to; a name that ends
# in - or _ is a prefix (build/rt_ names every rt_*)
set_names() {
  local t
  for t in "${trees[@]}"; do
    git -C "$t" grep --untracked -h -o -I -E -e 'build/[A-Za-z0-9_.@+-]+' \
      -e '"build"[[:space:]]*[,/][[:space:]]*"[A-Za-z0-9_.@+-]+"' 2>/dev/null
  done | sed -E 's#^build/##; s#^"build"[[:space:]]*[,/][[:space:]]*"##; s#"$##; s#\.+$##' | grep -v '^$' |
    sort -u > "$tmp/names"
  # the build/ entries that hold a tracked file (build/diff.sh is one)
  for t in "${trees[@]}"; do
    git -C "$t" ls-files -- build/ 2>/dev/null | sed -n 's#^build/\([^/]*\).*#\1#p' | sort -u |
      awk -v p="$t/build/" '{print p $0}'
  done > "$tmp/tracked"
}
named() { awk -v n="$1" '$0 == n || ($0 ~ /[-_]$/ && index(n, $0) == 1) {f = 1; exit} END {exit !f}' "$tmp/names"; }
# the paths the running processes have open, their working directories and programs among them
lsof -n -P -Fn 2>/dev/null | sed -n 's/^n\(\/.*\)$/\1/p' | sort -u > "$tmp/open"
open_in() { awk -v d="$1" '$0 == d || index($0, d "/") == 1 {f = 1; exit} END {exit !f}' "$tmp/open"; }
is_worktree() { awk -v d="$1" '$0 == d || index($0, d "/") == 1 {f = 1; exit} END {exit !f}' "$tmp/worktrees"; }
# the bytes an entry's removal frees, in KiB: its files that have no other name
own_kb() { find "$1" -type f -links 1 -ls 2>/dev/null | awk '{s += $7} END {printf "%d", s / 1024}'; }
# the newest write or access among an entry's files that have no other name (its own when it has none)
last_use() {
  local s
  s=$(find "$1" \( -type f -o -type l \) -links 1 -print0 2>/dev/null | xargs -0 stat "${stat_fmt[@]}" 2>/dev/null |
      awk '{for (i = 1; i <= 2; i++) if ($i > m) m = $i} END {print m + 0}')
  [ "$s" -gt 0 ] || s=$(stat "${stat_fmt[@]}" "$1" | awk '{print ($1 > $2) ? $1 : $2}')
  fmt_date "$s"
}

# why a build entry stays, nothing when it goes ($1 the entry, $2 the build/ it is in). A hard link's times are
# every name's (a unit-cache object linked into a build is touched by the next build that hits it), so only the
# files with one name speak for the entry.
why_kept() {
  local e=$1 b=$2 n=${1##*/} k f
  for k in "${keeps[@]}"; do [ "$k" = "$e" ] && { echo "--keep"; return; }; done
  if grep -qxF "$e" "$tmp/tracked"; then echo "holds a file git tracks"; return; fi
  case "$n" in unit-cache|worktree_archive) echo "$n"; return ;; esac
  if is_worktree "$e"; then echo "a worktree"; return; fi
  if named "$n"; then echo "named in the repository's files"; return; fi
  if [ -e "$e/.keep" ]; then echo "has a .keep"; return; fi
  if open_in "$e"; then echo "a file in it is open"; return; fi
  f=$(find "$e" -name node_modules -prune -o -name .git -prune -print 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then echo "holds a git checkout: ${f#"$b"/}"; return; fi
  f=$(find "$e" \( \( -type d -o -links 1 \) -newer "$tmp/cutoff" \) -print 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then echo "changed within $days days: ${f#"$b"/}"; return; fi
  f=$(find "$e" \( -type f -o -type l \) -links 1 -anewer "$tmp/cutoff" -print 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then echo "accessed within $days days: ${f#"$b"/}"; return; fi
  f=$(saved_work "$e")
  if [ -n "$f" ]; then echo "holds work git does not have: ${f#"$b"/}"; return; fi
}
# the expired files of a unit cache: written and read before the cutoff
expired() { find "$1" -type f ! -newer "$tmp/cutoff" ! -anewer "$tmp/cutoff" "${@:2}"; }

failed=0; caches_kb=0; builds_kb=0; n_caches=0; n_builds=0; n_kept=0
before=$(avail_kb)
: > "$tmp/gone"; : > "$tmp/plan"

if [ "$apply" = 0 ]; then
  # ---- the listing: what would go, saved as the plan
  if part worktrees; then
    echo "== worktrees (scripts/clean_worktrees.sh --days $days)"
    args=(--days "$days" --report "$tmp/gone")
    for k in "${keeps[@]}"; do [ -d "$k" ] && args+=(--keep "$k"); done
    "$script_dir/clean_worktrees.sh" "${args[@]}" || failed=1
    while IFS= read -r w; do printf 'worktree\t%s\n' "$w" >> "$tmp/plan"; done < "$tmp/gone"
    echo
  fi
  set_trees; set_names
  if part caches; then
    echo "== unit caches: entries no build used in $days days"
    for t in "${trees[@]}"; do
      c="$t/build/unit-cache"
      { [ -d "$c" ] && [ ! -L "$c" ]; } || continue
      shown=${c#"$main_tree"/}
      if open_in "$c"; then printf '  %-44s keep: a file in it is open (a build)\n' "$shown"; continue; fi
      n=$(expired "$c" -print | wc -l | tr -d ' ')
      all=$(find "$c" -type f | wc -l | tr -d ' ')
      kb=$(expired "$c" -links 1 -ls | awk '{s += $7} END {printf "%d", s / 1024}')
      printf '  %-44s %7s  %d of %d files\n' "$shown" "$(human "$kb")" "$n" "$all"
      [ "$n" -gt 0 ] || continue
      printf 'cache\t%s\n' "$c" >> "$tmp/plan"
      caches_kb=$((caches_kb + kb)); n_caches=$((n_caches + 1))
    done
    echo
  fi
  if part builds; then
    echo "== build outputs: entries of build/ nothing used in $days days"
    : > "$tmp/removes"; : > "$tmp/kept"
    for t in "${trees[@]}"; do
      b="$t/build"
      { [ -d "$b" ] && [ ! -L "$b" ]; } || continue
      while IFS= read -r -d '' e; do
        why=$(why_kept "$e" "$b")
        case "$why" in unit-cache|worktree_archive|"a worktree") continue ;; esac
        kb=$(own_kb "$e")
        if [ -n "$why" ]; then
          n_kept=$((n_kept + 1))
          printf '%s\t%s\t  %-44s %7s  %s\n' "$kb" "${why%%:*}" "${e#"$main_tree"/}" "$(human "$kb")" "$why" >> "$tmp/kept"
        else
          printf '%s\t  %-44s %7s  last used %s\n' "$kb" "${e#"$main_tree"/}" "$(human "$kb")" "$(last_use "$e")" >> "$tmp/removes"
          printf 'build\t%s\n' "$e" >> "$tmp/plan"
          builds_kb=$((builds_kb + kb)); n_builds=$((n_builds + 1))
        fi
      done < <(find "$b" -mindepth 1 -maxdepth 1 -print0 | sort -z)
    done
    tab=$(printf '\t')
    echo "remove ($n_builds):"
    if [ "$verbose" = 1 ]; then
      sort -t "$tab" -k1,1 -rn "$tmp/removes" | cut -f2-
    else
      sort -t "$tab" -k1,1 -rn "$tmp/removes" | awk -F "$tab" '$1 >= 1024' | cut -f2-
      read -r n_small kb_small < <(awk -F "$tab" '$1 < 1024 {n++; s += $1} END {print n + 0, s + 0}' "$tmp/removes")
      [ "$n_small" -gt 0 ] && echo "  and $n_small entries under 1 MB, $(human "$kb_small") in all (-v lists them, the plan has them)"
    fi
    echo "keep ($n_kept):"
    if [ "$verbose" = 1 ]; then
      sort -t "$tab" -k1,1 -rn "$tmp/kept" | cut -f3-
    else
      sort -t "$tab" -k1,1 -rn "$tmp/kept" | awk -F "$tab" '$1 >= 1048576' | cut -f3-
      awk -F "$tab" '$1 < 1048576 {n[$2]++; s[$2] += $1} END {for (k in n) print s[k] "\t" n[k] "\t" k}' "$tmp/kept" |
        sort -t "$tab" -k1,1 -rn | while IFS="$tab" read -r kb n why; do
          echo "  and $n under 1 GB, $(human "$kb") in all: $why"
        done
      echo "  (-v lists every entry)"
    fi
    echo
  fi
  n_wt=$(grep -c '^worktree' "$tmp/plan")
  if [ ! -s "$tmp/plan" ]; then
    rm -f "$plan"; echo "nothing to remove"; exit $failed
  fi
  { printf 'clean_disk.plan %s %s %s\n' "$now" "$days" "$only"; cat "$tmp/plan"; } > "$plan"
  echo "planned: worktrees $n_wt (their sizes above), caches $n_caches ($(human "$caches_kb")), build entries $n_builds ($(human "$builds_kb"))"
  echo "the plan is $plan: scripts/clean_disk.sh --apply removes what it lists, until $(fmt_date $((now + 86400)))"
  exit $failed
fi

# ---- --apply: what the plan lists, each checked again
echo "== the plan of $(fmt_date "$made") (--days $days --only $only)"
args=()
while IFS="$(printf '\t')" read -r kind path; do
  [ "$kind" = worktree ] && [ -d "$path" ] && args+=(--only "$path")
done < <(tail -n +2 "$plan")
if [ "${#args[@]}" -gt 0 ]; then
  echo "== worktrees"
  "$script_dir/clean_worktrees.sh" --apply --days "$days" "${args[@]}" | grep -v 'keep: not named with --only'
  [ "${PIPESTATUS[0]}" = 0 ] || failed=1
  echo
fi
set_trees; set_names
tree_build() { local t; for t in "${trees[@]}"; do [ "$1" = "$t/build" ] && return 0; done; return 1; }
echo "== caches and build outputs"
while IFS="$(printf '\t')" read -r kind path; do
  shown=${path#"$main_tree"/}
  case "$kind" in
    cache)
      case "$path" in */build/unit-cache) ;; *) echo "  $shown: refused, not a build/unit-cache"; failed=1; continue ;; esac
      tree_build "${path%/unit-cache}" || { echo "  $shown: refused, in no tree's build/"; failed=1; continue; }
      { [ -d "$path" ] && [ ! -L "$path" ]; } || { echo "  $shown: gone already"; continue; }
      if open_in "$path"; then echo "  $shown: kept, a file in it is open (a build)"; continue; fi
      n=$(expired "$path" -print | wc -l | tr -d ' ')
      kb=$(expired "$path" -links 1 -ls | awk '{s += $7} END {printf "%d", s / 1024}')
      expired "$path" -delete || failed=1
      find "$path" -mindepth 1 -maxdepth 1 -type d -name 'lto*' -empty -delete 2>/dev/null
      echo "  $shown: $n files removed, $(human "$kb")"
      caches_kb=$((caches_kb + kb)) ;;
    build)
      b=${path%/*}
      case "${path##*/}" in ''|.|..) echo "  $shown: refused, not an entry's name"; failed=1; continue ;; esac
      tree_build "$b" || { echo "  $shown: refused, in no tree's build/"; failed=1; continue; }
      { [ -e "$path" ] || [ -L "$path" ]; } || { echo "  $shown: gone already"; continue; }
      why=$(why_kept "$path" "$b")
      if [ -n "$why" ]; then echo "  $shown: kept now ($why)"; continue; fi
      kb=$(own_kb "$path")
      if rm -rf -- "$path"; then echo "  $shown: removed, $(human "$kb")"; builds_kb=$((builds_kb + kb))
      else echo "  $shown: rm failed"; failed=1; fi ;;
  esac
done < <(tail -n +2 "$plan")
rm -f "$plan"
after=$(avail_kb)
echo
echo "removed: caches $(human "$caches_kb"), build entries $(human "$builds_kb"); free space $(human "$before") -> $(human "$after")"
exit $failed
