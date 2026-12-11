#!/usr/bin/env python3
"""prof_merge.py <out pcs> <pcs>... [--drop SYMBOL]...: the profiles of several processes or runs of one
binary (TSAOT_PROF_PC writes <path> for the main process and <path>.<pid> for every worker) added up into
one file of the same format, for scripts/prof_pc.py. Each run has its own load address (the `slide` of the
first line): the program's addresses are moved to the first file's. `--drop poll` leaves out the samples
of a system function (a worker waiting for a message sits in `poll`), so that the percentages are of the
time the workers ran."""
import sys, collections
args = sys.argv[1:]; drop = set()
while '--drop' in args:
    i = args.index('--drop'); drop.add(args[i + 1]); del args[i:i + 2]
out, files = args[0], args[1:]
IMAGE = 0x100000000; SPAN = 0x20000000        # as in prof_window.py
rows = collections.Counter(); names = {}; head = None; slide0 = 0; dropped = 0
for path in files:
    lines = open(path).read().split('\n')
    if len(lines) < 2 or not lines[0].startswith('slide'): continue
    slide = int(lines[0].split()[1], 16)
    if head is None: head, slide0 = lines[0], slide
    def moved(a: str) -> str:
        v = int(a, 16)
        if IMAGE + slide <= v < IMAGE + slide + SPAN: return format(v - slide + slide0, 'x')
        return a
    for l in lines[2:]:
        p = l.split()
        if len(p) < 2: continue
        c = int(p[1]); img = p[2] if len(p) > 2 else ''; sym = p[3] if len(p) > 3 else ''
        if sym.split('+')[0] in drop: dropped += c; continue
        lr = moved(p[4]) if len(p) > 4 else '0'; lr2 = moved(p[5]) if len(p) > 5 else '0'
        key = (moved(p[0]), lr, lr2); rows[key] += c; names[key] = (img, sym)
with open(out, 'w') as f:
    f.write(head + '\n'); f.write(f"samples {sum(rows.values())}\n")
    for (pc, lr, lr2), c in sorted(rows.items()):
        img, sym = names[(pc, lr, lr2)]
        f.write(f"{pc} {c} {img} {sym} {lr} {lr2}\n")
print(f"{sum(rows.values())} samples of {len(files)} file(s), {dropped} dropped -> {out}")
