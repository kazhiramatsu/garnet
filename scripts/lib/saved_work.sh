# saved_work.sh: what the cleaning scripts (clean_disk.sh, clean_worktrees.sh) must not take for a build output.
# Source this file and call from inside the repository.
#
#   saved_work <dir>   print the first note, patch, backup or archive under <dir> that git does not have;
#                      nothing when there is none
#
# A note or a patch under build/ (an agent's handoff and runbook, a review's proposals, an experiment's diff) is
# someone's work, not the output of a build, however long nobody opened it; a backup (*.bak, and the *.orig and
# *.rej a patch leaves) and an archive (*.tar.gz, *.zip, a git bundle) were kept on purpose. A copy of one of the
# repository's own files (a snapshot of runtime/ with its README.md) is no such work: its content is a blob git
# has. Nothing under node_modules/ counts (an install).
# Hashing a file reads it, which sets its access time (APFS: the first read after a write), and the cleaning
# scripts take a recent access for a use: the access time is put back.
saved_work() {
  local f h ref
  ref=$(mktemp "${TMPDIR:-/tmp}/saved_work.XXXXXX") || { echo "(no temporary file to check $1 with)"; return; }
  while IFS= read -r -d '' f; do
    case "$f" in *.tar|*.tar.gz|*.tgz|*.zip|*.bundle) echo "$f"; break ;; esac
    touch -r "$f" "$ref" 2>/dev/null
    h=$(git hash-object -- "$f" 2>/dev/null)
    touch -a -r "$ref" "$f" 2>/dev/null
    if [ -z "$h" ] || ! git cat-file -e "$h" 2>/dev/null; then echo "$f"; break; fi
  done < <(find "$1" -name node_modules -prune -o -type f \( -name '*.md' -o -name '*.markdown' -o -iname 'readme*' \
             -o -name '*.patch' -o -name '*.diff' -o -name '*.bak' -o -name '*.orig' -o -name '*.rej' \
             -o -name '*.bundle' -o -name '*.tar' -o -name '*.tar.gz' -o -name '*.tgz' -o -name '*.zip' \) \
             -print0 2>/dev/null)
  rm -f "$ref"
}
