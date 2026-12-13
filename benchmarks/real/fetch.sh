#!/usr/bin/env bash
# The clones of the real projects, at their pinned commits (benchmarks/real/pins.tsv):
#   bash benchmarks/real/fetch.sh [name...]      (no name: every pin)
# A clone that exists is left as it is; one whose HEAD is not the pin is reported, not moved (it may be a
# measurement in progress). One commit is fetched, without the history.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PINS="$ROOT/benchmarks/real/pins.tsv"
DEST="$ROOT/build/real"
mkdir -p "$DEST"
rc=0
wanted=" $* "
while IFS=$'\t' read -r name repo commit; do
  case "$name" in ''|'#'*) continue ;; esac
  if [ $# -gt 0 ] && [[ "$wanted" != *" $name "* ]]; then continue; fi
  dir="$DEST/$name"
  if [[ "$repo" == =* ]]; then
    target="$DEST/${repo#=}"
    if [ -e "$dir" ] || [ -L "$dir" ]; then echo "[real] $name: present"; continue; fi
    [ -d "$target" ] || bash "${BASH_SOURCE[0]}" "${repo#=}" < /dev/null || { rc=1; continue; }
    ln -s "$target" "$dir" && echo "[real] $name: a link to ${repo#=}"
    continue
  fi
  if [ -d "$dir/.git" ]; then
    have="$(git -C "$dir" rev-parse HEAD 2>/dev/null)"
    if [ "$have" = "$commit" ]; then echo "[real] $name: present at ${commit:0:7}"
    else echo "[real] $name: present at ${have:0:7}, the pin is ${commit:0:7} (left as it is)"; fi
    continue
  fi
  if [ -e "$dir" ]; then echo "[real] $name: $dir exists and is no clone"; rc=1; continue; fi
  echo "[real] $name: fetching ${commit:0:7} of $repo"
  if git init -q "$dir" < /dev/null && git -C "$dir" remote add origin "$repo" < /dev/null &&
     git -C "$dir" fetch -q --depth 1 origin "$commit" < /dev/null &&
     git -C "$dir" -c advice.detachedHead=false checkout -q FETCH_HEAD < /dev/null; then
    :
  else
    echo "[real] $name: the fetch FAILED"; rc=1
  fi
done < "$PINS"
exit $rc
