#!/usr/bin/env bash
# What garnet's gates need on a hosted Linux runner (.github/workflows/ci.yml), and on any Ubuntu or Debian: clang and
# lld (the builds in units are ThinLTO's, which GNU ld does not link as they ask), clang's own runtime (the
# profiles, the address sanitizer), curl's headers. The gates take the
# compiler from TSAOT_CC; `cc` and `gcc` are clang too, as they are on macOS, for the gates that call them by name
# (TSAOT_KEEP_GCC=1 leaves the system's). With `kpi`: perf, time and valgrind as well, for scripts/kpi.sh.
set -euo pipefail
V="${TSAOT_CLANG_VERSION:-18}"
missing=()
for p in "clang-$V" "lld-$V" "llvm-$V" "libclang-rt-$V-dev" libcurl4-openssl-dev; do dpkg -s "$p" > /dev/null 2>&1 || missing+=("$p"); done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "+ apt-get install ${missing[*]}"
  sudo apt-get update -q > /dev/null
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q "${missing[@]}" > /dev/null
fi
if [ "${1:-}" = kpi ]; then
  [ -x /usr/bin/time ] || sudo apt-get install -y -q time > /dev/null
  command -v perf > /dev/null || { sudo apt-get update -q > /dev/null; sudo apt-get install -y -q linux-tools-common "linux-tools-$(uname -r)" > /dev/null; }
  command -v valgrind > /dev/null || { sudo apt-get update -q > /dev/null; sudo apt-get install -y -q valgrind > /dev/null; }
  sudo sysctl -q -w kernel.perf_event_paranoid=-1
fi
for t in clang clang++ ld.lld llvm-profdata llvm-ar llvm-nm; do sudo ln -sf "/usr/bin/$t-$V" "/usr/local/bin/$t"; done
if [ "${TSAOT_KEEP_GCC:-0}" != 1 ]; then for t in cc gcc; do sudo ln -sf "/usr/bin/clang-$V" "/usr/local/bin/$t"; done; fi
if [ -n "${GITHUB_ENV:-}" ]; then echo "TSAOT_CC=clang -O2" >> "$GITHUB_ENV"; fi
clang --version | head -1; ld.lld --version
