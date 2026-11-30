#!/usr/bin/env bash
# Instructions and cycles of two builds of a real-project driver, alternating, from inside the project's clone. These do
# not move with Low Power Mode or the machine's load, the wall clock does: this is the A/B a battery run can read.
#   cd build/real/<name> && bash "$ROOT/scripts/real_insn_ab.sh" <rounds> <binary A> <binary B>
# ($ROOT the checkout: build/real can be a link into another checkout's build/. The drivers are
# build/real/<name>-work/driver.<tag>; the gate runners of Sessions 363 to 370 carried a copy each.)
set -u
N=$1; A=$2; B=$3; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
one() { # <name> <binary>
  /usr/bin/time -l "$2" > "$W/$1.out" 2> "$W/$1.err" || echo "[$1] exit $?"
  awk '/instructions retired/ {i=$1} /cycles elapsed/ {c=$1} /maximum resident/ {m=$1} END {printf "%d %d %.1f\n", i, c, m/1048576}' "$W/$1.err" >> "$W/$1.txt"
}
for r in $(seq "$N"); do one A "$A"; one B "$B"; done
cmp -s "$W/A.out" "$W/B.out" && echo "outputs: identical" || echo "outputs: DIFFER"
python3 - "$W/A.txt" "$W/B.txt" "$(basename "$A")" "$(basename "$B")" <<'PY'
import sys, statistics
rows = [[list(map(float, l.split())) for l in open(f)] for f in sys.argv[1:3]]
med = []
for n, rs in zip(sys.argv[3:5], rows):
    m = [statistics.median(c) for c in zip(*rs)]
    med.append(m)
    print(f"{n}: insn {m[0]/1e9:.3f} G, cycles {m[1]/1e9:.3f} G, rss {m[2]:.1f} MB")
print(f"B/A: insn {med[1][0]/med[0][0]:.4f}, cycles {med[1][1]/med[0][1]:.4f}, rss {med[1][2]/med[0][2]:.3f}")
PY
