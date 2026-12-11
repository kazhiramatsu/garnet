#!/usr/bin/env python3
"""prof_fn.py <pcs> <binary> <symbol> [--min N] [--lines]: one function's disassembly with the samples of a
profile (TSAOT_PROF_PC, or a window / a merge of several: prof_window.py, prof_merge.py) beside each
instruction. The percentage is of the profile's samples; `--min N` prints only the instructions with N
samples or more and their two neighbours on each side; `--lines` adds the C line of each instruction (a
build with line tables that atos can read: TSAOT_UNITS_LTO=0)."""
import re, sys, subprocess, collections
args = sys.argv[1:]; least = 0; with_lines = False
if '--min' in args:
    i = args.index('--min'); least = int(args[i + 1]); del args[i:i + 2]
if '--lines' in args: args.remove('--lines'); with_lines = True
pcf, binary, symbol = args[0], args[1], args[2]
lines = open(pcf).read().split('\n')
slide = int(lines[0].split()[1], 16)
cnt = collections.Counter(); total = 0
for l in lines[2:]:
    p = l.split()
    if len(p) < 2: continue
    c = int(p[1]); total += c; cnt[int(p[0], 16) - slide] += c
out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', f'--disassemble-symbols=_{symbol}', binary],
                     capture_output=True, text=True).stdout.split('\n')
rows = []
for l in out:
    m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
    if m: rows.append((int(m.group(1), 16), m.group(2).strip()))
if not rows: sys.exit(f"no symbol _{symbol} in {binary}")
src = {}
if with_lines:
    res = subprocess.run(['atos', '-o', binary, '-l', '0x100000000'] + [hex(a) for a, _ in rows], capture_output=True, text=True).stdout.split('\n')
    for (a, _), r in zip(rows, res):
        m = re.search(r'\(([^:()]+):(\d+)\)\s*$', r)
        src[a] = f"{m.group(1)}:{m.group(2)}" if m else ''
inside = sum(cnt[a] for a, _ in rows)
print(f"{symbol}: {inside} samples, {100 * inside / total:.2f}% of {total}; {len(rows)} instructions")
keep = set()
for i, (a, _) in enumerate(rows):
    if cnt[a] >= least:
        for j in range(max(0, i - 2), min(len(rows), i + 3)): keep.add(j)
last = -1
for i, (a, ins) in enumerate(rows):
    if least and i not in keep: continue
    if last >= 0 and i != last + 1: print('   ...')
    last = i
    c = cnt[a]; mark = f"{c:5d} {100 * c / total:5.2f}%" if c else ' ' * 12
    print(f"{mark}  {a:x}: {ins[:90]:90s} {src.get(a, '')}")
