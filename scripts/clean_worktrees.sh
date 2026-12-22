#!/usr/bin/env bash
# clean_worktrees.sh: remove the git worktrees of this repository that nobody needs any more.
#
# A worktree is removed only when nothing would be lost and nothing uses it:
#   - it is not the main working tree, not the one the current directory is in, not the one holding this
#     script, not locked (`git worktree lock`), not named with --keep;
#   - no process has a file open in it (its working directory and the programs it runs among them); no file in
#     it was written in the last --days days (3), and none of its ignored files (build outputs) was run or mapped
#     in that time: their access time, which APFS sets at an exec, at an mmap and at the first read after a write
#     (a tracked file's is not asked: this script's own `git status` reads the changed ones);
#   - its commit is on a branch, a remote branch or a tag (a detached worktree's commit is not left
#     unreachable);
#   - it holds no uncommitted work: every modified, added, deleted or untracked file is as main has it (the
#     work landed there) or lies under node_modules/ (an install);
#   - no checkout below it (its build/ may hold worktrees of other repositories) would lose anything: none is
#     a clone, none has an uncommitted change, every one's commit is on a ref of its repository;
#   - its ignored files hold no work git does not have: a note, a patch or an archive (scripts/lib/saved_work.sh;
#     a copy of one of the repository's files does not count).
# Its branch stays; its ignored files (build outputs) go with it, and the worktrees below it are pruned from
# their repositories. An entry whose directory is gone is pruned.
#
# usage: scripts/clean_worktrees.sh [--apply] [--archive] [--days N] [--keep PATH]... [--report FILE]
#   (no option)  list the worktrees and what --apply would do; nothing changes
#   --apply      remove the worktrees listed as "remove" and prune the entries of missing directories
#   --archive    with --apply, also remove the worktrees kept only for uncommitted work or an unreachable
#                commit, after saving the work under <main working tree>/build/worktree_archive/<name>-<time>/
#                (changes.patch for the tracked files, untracked.tar.gz for the others) and the commit as
#                the branch attic/<name>-<time>
#   --days N     how recent a use keeps a worktree (0: none does)
#   --keep PATH  keep this worktree too (repeatable)
#   --only PATH  consider this worktree only and keep the others (repeatable)
#   --report FILE  append the path of every worktree removed (without --apply: to be removed) to FILE

apply=0; archive=0; days=3; keeps=""; onlys=""; report=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) apply=1 ;;
    --archive) archive=1 ;;
    --days) days=${2:-}; shift
            case "$days" in ''|*[!0-9]*) echo "--days needs a number of days" >&2; exit 2 ;; esac ;;
    --keep) [ -d "${2:-}" ] || { echo "--keep: no directory '${2:-}'" >&2; exit 2; }
            keeps="$keeps$(cd "$2" && pwd -P)
"; shift ;;
    --only) [ -d "${2:-}" ] || { echo "--only: no directory '${2:-}'" >&2; exit 2; }
            onlys="$onlys$(cd "$2" && pwd -P)
"; shift ;;
    --report) report=${2:-}; shift
              [ -n "$report" ] || { echo "--report needs a file" >&2; exit 2; } ;;
    -h|--help) sed -n '2,/^$/s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
if [ "$archive" = 1 ] && [ "$apply" = 0 ]; then echo "--archive works with --apply" >&2; exit 2; fi
command -v lsof >/dev/null || { echo "lsof is needed to see which worktrees are in use" >&2; exit 1; }

here=$(pwd -P)
script_dir=$(cd "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null) ||
  { echo "not in a git repository" >&2; exit 1; }
cd "$repo" || exit 1
. "$script_dir/lib/saved_work.sh" || exit 1
main_ref=refs/heads/main
git rev-parse -q --verify "$main_ref" >/dev/null || { echo "no branch main" >&2; exit 1; }
stamp=$(date +%Y%m%d-%H%M%S)

# a file whose modification time is the cutoff: a use before it does not count (find -newer, -anewer)
cutoff=$(mktemp "${TMPDIR:-/tmp}/clean_worktrees.XXXXXX") || exit 1
trap 'rm -f "$cutoff"' EXIT
t=$(( $(date +%s) - days * 86400 ))
touch -t "$(date -r "$t" +%Y%m%d%H%M.%S 2>/dev/null || date -d "@$t" +%Y%m%d%H%M.%S)" "$cutoff" || exit 1

# the worktrees: path, commit, branch ("" when detached), locked, prunable
paths=(); heads=(); branches=(); locks=(); prunes=()
p=""; h=""; b=""; l=""; pr=""
flush() {
  if [ -n "$p" ]; then paths+=("$p"); heads+=("$h"); branches+=("$b"); locks+=("$l"); prunes+=("$pr"); fi
  p=""; h=""; b=""; l=""; pr=""
}
while IFS= read -r line; do
  case "$line" in
    "worktree "*) flush; p=${line#worktree } ;;
    "HEAD "*) h=${line#HEAD } ;;
    "branch "*) b=${line#branch refs/heads/} ;;
    locked*) l=1 ;;
    prunable*) pr=1 ;;
  esac
done < <(git worktree list --porcelain)
flush
main_tree=$(cd "${paths[0]}" && pwd -P)
archive_root="$main_tree/build/worktree_archive"

# the files the running processes have open, their working directories and programs among them
# (lsof: p<pid>, c<command>, n<path>)
opens=$(lsof -n -P -Fpcn 2>/dev/null |
  awk '/^p/{pid=substr($0,2)} /^c/{cmd=substr($0,2)} /^n\//{print substr($0,2) "\t" pid " " cmd}')

inside() { case "$1/" in "$2"/*) return 0 ;; esac; return 1; }   # $1 is $2 or below it

# the first sign that the worktree was used since the cutoff, nothing when there is none: a file written
# (anywhere but .git), or an ignored file (a build output) run or mapped
recent_use() {
  local w=$1 f p
  f=$(find "$w" -path "$w/.git" -prune -o -type f -newer "$cutoff" -print 2>/dev/null | head -n 1)
  if [ -n "$f" ]; then echo "changed within $days days: ${f#"$w"/}"; return; fi
  while IFS= read -r -d '' p; do
    f=$(find "$w/$p" -type f -anewer "$cutoff" -print 2>/dev/null | head -n 1)
    if [ -n "$f" ]; then echo "accessed within $days days: ${f#"$w"/}"; return; fi
  done < <(git -C "$w" ls-files -z --others --ignored --exclude-standard --directory 2>/dev/null)
}
# the first note, patch or archive git does not have among the worktree's ignored files, nothing when none is
ignored_work() {
  local w=$1 p f
  while IFS= read -r -d '' p; do
    f=$(saved_work "$w/$p")
    if [ -n "$f" ]; then echo "work git does not have among its ignored files: ${f#"$w"/}"; return; fi
  done < <(git -C "$w" ls-files -z --others --ignored --exclude-standard --directory 2>/dev/null)
}
# the checkouts below a worktree (worktrees or clones of other repositories in its build/), one .git per line
nested_gits() {
  find "$1" \( -path "$1/.git" -o -name node_modules \) -prune -o -name .git -prune -print0 2>/dev/null
}
# the first checkout below the worktree that would lose something with it, nothing when none would: a clone
# (its repository goes too), a broken one, an uncommitted change, a commit no ref of its repository holds
nested_work() {
  local w=$1 g d
  while IFS= read -r -d '' g; do
    d=${g%/.git}
    if [ -d "$g" ]; then echo "a clone below it: ${d#"$w"/}"; return; fi
    if ! git -C "$d" rev-parse -q --verify HEAD >/dev/null 2>&1; then echo "a broken checkout below it: ${d#"$w"/}"; return; fi
    if [ -n "$(git --no-optional-locks -C "$d" status --porcelain 2>/dev/null | head -n 1)" ]; then
      echo "uncommitted changes in a checkout below it: ${d#"$w"/}"; return
    fi
    if [ -z "$(git -C "$d" for-each-ref --count=1 --contains HEAD --format=x refs/heads refs/remotes refs/tags 2>/dev/null)" ]; then
      echo "a checkout below it is on a commit no ref holds: ${d#"$w"/}"; return
    fi
  done < <(nested_gits "$w")
}
# the repositories of the worktrees below a worktree (their common directories), to prune once it is gone
nested_repos() {
  local g
  nested_gits "$1" | while IFS= read -r -d '' g; do
    (cd "${g%/.git}" 2>/dev/null && cd "$(git rev-parse --git-common-dir 2>/dev/null)" 2>/dev/null && pwd -P)
  done | sort -u
}

# the file is as main has it: the same blob, or absent from both
as_on_main() {
  local w=$1 f=$2 m
  m=$(git rev-parse -q --verify "$main_ref:$f" 2>/dev/null)
  if [ -e "$w/$f" ] || [ -L "$w/$f" ]; then
    [ -n "$m" ] && [ "$(git -C "$w" hash-object -- "$f" 2>/dev/null)" = "$m" ]
  else
    [ -z "$m" ]
  fi
}
# the uncommitted paths of a worktree that are neither as on main nor under node_modules/, one per line
unsaved_paths() {
  local w=$1 entry xy path rest f
  git --no-optional-locks -C "$w" status --porcelain=v1 -z --untracked-files=normal 2>/dev/null |
  while IFS= read -r -d '' entry; do
    xy=${entry:0:2}; path=${entry:3}
    case "$xy" in R*|C*) IFS= read -r -d '' rest; echo "$path (renamed from $rest)"; continue ;; esac
    case "/$path" in */node_modules|*/node_modules/|*/node_modules/*) continue ;; esac
    case "$xy$path" in
      "??"*/) git -C "$w" ls-files --others --exclude-standard -z -- "$path" |
              while IFS= read -r -d '' f; do
                case "/$f" in */node_modules/*) continue ;; esac
                as_on_main "$w" "$f" || echo "$f"
              done ;;
      *) as_on_main "$w" "$path" || echo "$path" ;;
    esac
  done
}
# save a worktree's uncommitted work (and its commit when no ref holds it) before it goes
archive_worktree() {
  local w=$1 name=$2 head=$3 branch=$4 unreachable=$5 dest
  dest="$archive_root/$name-$stamp"
  mkdir -p "$dest" || return 1
  printf 'worktree %s\nHEAD %s\nbranch %s\n' "$w" "$head" "${branch:-(detached)}" > "$dest/HEAD.txt"
  git -C "$w" diff --binary HEAD > "$dest/changes.patch" || return 1
  [ -s "$dest/changes.patch" ] || rm -f "$dest/changes.patch"
  git -C "$w" ls-files --others --exclude-standard -z |
    while IFS= read -r -d '' f; do case "/$f" in */node_modules/*) ;; *) printf '%s\0' "$f" ;; esac; done > "$dest/untracked.list"
  if [ -s "$dest/untracked.list" ]; then
    tar -C "$w" --null -T "$dest/untracked.list" -czf "$dest/untracked.tar.gz" || return 1
  fi
  rm -f "$dest/untracked.list"
  if [ "$unreachable" = 1 ]; then
    git branch "attic/$name-$stamp" "$head" || return 1
    echo "attic/$name-$stamp" >> "$dest/HEAD.txt"
  fi
  echo "    saved in $dest"
}

n_remove=0; n_keep=0; n_archived=0; failed=0
printf '%-28s %-22s %-10s %s\n' "worktree" "branch" "commit" "verdict"
for i in "${!paths[@]}"; do
  [ "$i" = 0 ] && continue                          # the main working tree
  w=${paths[$i]}; head=${heads[$i]}; branch=${branches[$i]}
  name=$(basename "$w"); shown=${w#"$main_tree"/}
  date=$(git log -1 --format=%cs "$head" 2>/dev/null)
  label="${branch:-(detached)}"
  if [ -n "${prunes[$i]}" ] || [ ! -d "$w" ]; then
    printf '%-28s %-22s %-10s %s\n' "$shown" "$label" "$date" "prune: its directory is gone"
    continue
  fi
  wp=$(cd "$w" && pwd -P)
  verdict=""; unsaved=""; unreachable=0
  if [ -n "${locks[$i]}" ]; then verdict="keep: locked"
  elif inside "$here" "$wp"; then verdict="keep: the current directory is in it"
  elif inside "$script_dir" "$wp"; then verdict="keep: this script is in it"
  elif printf '%s' "$keeps" | grep -qxF "$wp"; then verdict="keep: --keep"
  elif [ -n "$onlys" ] && ! printf '%s' "$onlys" | grep -qxF "$wp"; then verdict="keep: not named with --only"
  else
    proc=$(printf '%s\n' "$opens" | awk -F'\t' -v d="$wp" 'd != "" && ($1 == d || index($1, d "/") == 1) {print $2; exit}')
    if [ -n "$proc" ]; then verdict="keep: in use (process $proc)"
    elif [ "$days" -gt 0 ] && recent=$(recent_use "$wp") && [ -n "$recent" ]; then
      verdict="keep: in use ($recent)"
    fi
  fi
  if [ -z "$verdict" ]; then
    nested=$(nested_work "$wp")
    [ -n "$nested" ] || nested=$(ignored_work "$wp")
    [ -n "$nested" ] && verdict="keep: $nested"
  fi
  if [ -z "$verdict" ]; then
    [ -n "$(git for-each-ref --count=1 --contains "$head" --format=x refs/heads refs/remotes refs/tags 2>/dev/null)" ] || unreachable=1
    unsaved=$(unsaved_paths "$wp")
    if [ -n "$unsaved" ] || [ "$unreachable" = 1 ]; then
      why=""
      [ "$unreachable" = 1 ] && why="its commit is on no branch"
      if [ -n "$unsaved" ]; then
        count=$(printf '%s\n' "$unsaved" | wc -l | tr -d ' ')
        why="${why:+$why, }$count uncommitted path(s) not as on main: $(printf '%s\n' "$unsaved" | head -n 3 | paste -sd' ' -)"
        [ "$count" -gt 3 ] && why="$why ..."
      fi
      if [ "$archive" = 1 ]; then verdict="archive, then remove ($why)"; else verdict="keep: $why"; fi
    else
      verdict="remove"
    fi
  fi
  case "$verdict" in
    remove|archive*) size=$(du -sh "$wp" 2>/dev/null | awk '{print $1}')
                     printf '%-28s %-22s %-10s %s\n' "$shown" "$label" "$date" "$verdict, $size${branch:+, branch $branch kept}" ;;
    *) printf '%-28s %-22s %-10s %s\n' "$shown" "$label" "$date" "$verdict"; n_keep=$((n_keep + 1)); continue ;;
  esac
  n_remove=$((n_remove + 1))
  if [ "$apply" = 0 ]; then
    [ -n "$report" ] && printf '%s\n' "$wp" >> "$report"
    continue
  fi
  case "$verdict" in
    archive*) archive_worktree "$wp" "$name" "$head" "$branch" "$unreachable" || { echo "    archiving failed: kept"; failed=1; continue; }
              n_archived=$((n_archived + 1)) ;;
  esac
  repos=$(nested_repos "$wp")
  # --force: what would stop a plain remove (untracked or changed files) is on main, under node_modules/ or saved
  if git worktree remove --force "$w"; then
    echo "    removed"
    [ -n "$report" ] && printf '%s\n' "$wp" >> "$report"
    printf '%s\n' "$repos" | while IFS= read -r r; do
      [ -n "$r" ] && [ -d "$r" ] && git --git-dir="$r" worktree prune
    done
  else
    echo "    git worktree remove failed"; failed=1
  fi
done

echo
if [ "$apply" = 1 ]; then
  git worktree prune -v
  echo "$n_remove removed ($n_archived archived), $n_keep kept"
else
  git worktree prune -n -v 2>&1 | sed 's/^Removing /would prune /'
  echo "$n_remove to remove, $n_keep to keep: nothing changed (--apply removes them; --archive also takes the kept-for-work ones)"
fi
exit $failed
