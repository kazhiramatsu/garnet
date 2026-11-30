#!/usr/bin/env bash
# clean_worktrees.sh: remove the git worktrees of this repository that nobody needs any more.
#
# A worktree is removed only when nothing would be lost and nothing uses it:
#   - it is not the main working tree, not the one the current directory is in, not the one holding this
#     script, not locked (`git worktree lock`), not named with --keep;
#   - no process has its working directory in it, and no file in it changed in the last --days days (3);
#   - its commit is on a branch, a remote branch or a tag (a detached worktree's commit is not left
#     unreachable);
#   - it holds no uncommitted work: every modified, added, deleted or untracked file is as main has it (the
#     work landed there) or lies under node_modules/ (an install).
# Its branch stays; its ignored files (build outputs) go with it. An entry whose directory is gone is pruned.
#
# usage: scripts/clean_worktrees.sh [--apply] [--archive] [--days N] [--keep PATH]...
#   (no option)  list the worktrees and what --apply would do; nothing changes
#   --apply      remove the worktrees listed as "remove" and prune the entries of missing directories
#   --archive    with --apply, also remove the worktrees kept only for uncommitted work or an unreachable
#                commit, after saving the work under <main working tree>/build/worktree_archive/<name>-<time>/
#                (changes.patch for the tracked files, untracked.tar.gz for the others) and the commit as
#                the branch attic/<name>-<time>
#   --days N     how recent a change keeps a worktree as in use (0: none does)
#   --keep PATH  keep this worktree too (repeatable)

apply=0; archive=0; days=3; keeps=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) apply=1 ;;
    --archive) archive=1 ;;
    --days) days=${2:-}; shift
            case "$days" in ''|*[!0-9]*) echo "--days needs a number of days" >&2; exit 2 ;; esac ;;
    --keep) [ -d "${2:-}" ] || { echo "--keep: no directory '${2:-}'" >&2; exit 2; }
            keeps="$keeps$(cd "$2" && pwd -P)
"; shift ;;
    -h|--help) sed -n '2,/^$/s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
if [ "$archive" = 1 ] && [ "$apply" = 0 ]; then echo "--archive works with --apply" >&2; exit 2; fi

here=$(pwd -P)
script_dir=$(cd "$(dirname "$0")" && pwd -P)
repo=$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null) ||
  { echo "not in a git repository" >&2; exit 1; }
cd "$repo" || exit 1
main_ref=refs/heads/main
git rev-parse -q --verify "$main_ref" >/dev/null || { echo "no branch main" >&2; exit 1; }
stamp=$(date +%Y%m%d-%H%M%S)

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

# the working directories of the running processes (lsof: p<pid>, c<command>, n<path>)
cwds=$(command -v lsof >/dev/null && lsof -a -d cwd -Fpcn 2>/dev/null |
  awk '/^p/{pid=substr($0,2)} /^c/{cmd=substr($0,2)} /^n/{print substr($0,2) "\t" pid " " cmd}')

inside() { case "$1/" in "$2"/*) return 0 ;; esac; return 1; }   # $1 is $2 or below it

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
  else
    proc=$(printf '%s\n' "$cwds" | awk -F'\t' -v d="$wp" 'd != "" && ($1 == d || index($1, d "/") == 1) {print $2; exit}')
    if [ -n "$proc" ]; then verdict="keep: in use (process $proc)"
    elif [ "$days" -gt 0 ] && recent=$(find "$wp" -path "$wp/.git" -prune -o -type f -mtime -"$days" -print 2>/dev/null | head -n 1) &&
         [ -n "$recent" ]; then
      verdict="keep: in use (changed within $days days: ${recent#"$wp"/})"
    fi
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
  [ "$apply" = 1 ] || continue
  case "$verdict" in
    archive*) archive_worktree "$wp" "$name" "$head" "$branch" "$unreachable" || { echo "    archiving failed: kept"; failed=1; continue; }
              n_archived=$((n_archived + 1)) ;;
  esac
  # --force: what would stop a plain remove (untracked or changed files) is on main, under node_modules/ or saved
  if git worktree remove --force "$w"; then echo "    removed"; else echo "    git worktree remove failed"; failed=1; fi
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
