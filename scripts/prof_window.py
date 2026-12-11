#!/usr/bin/env python3
"""prof_window.py <raw samples>[,<raw samples>...] <from ms> <to ms> <out pcs>: the samples of one window
of a profiled run (TSAOT_PROF_PC_RAW, times in microseconds since the sampler started) aggregated
into the pcs format of scripts/prof_pc.py (pc count image symbol+off lr lr2). The windows come
from the program's timeline (tsc-ts: TSC_TS_TIMELINE=1, marks in ms since the process started;
the sampler starts at the first allocation, a few ms later, so the edges are approximate).

Several runs of one binary, separated by commas, are added up: each run has its own load address
(the `slide` of its first line), so the program's addresses of the later runs are moved to the
first run's."""
import sys, collections
raws, t0, t1, out = sys.argv[1].split(','), float(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
IMAGE = 0x100000000          # the program's link address; the system's libraries are above 0x180000000
SPAN = 0x20000000            # more than any program's image and less than the distance to the libraries
rows = collections.Counter(); names = {}
head = None; slide0 = 0
for raw in raws:
    lines = open(raw).read().split('\n')
    slide = int(lines[0].split()[1], 16)
    if head is None: head, slide0 = lines[0], slide
    def moved(a: str) -> str:
        v = int(a, 16)
        if IMAGE + slide <= v < IMAGE + slide + SPAN: return format(v - slide + slide0, 'x')
        return a
    for l in lines[2:]:
        p = l.split()
        if len(p) < 6: continue
        t_ms = int(p[0]) / 1000.0
        if t_ms < t0 or t_ms >= t1: continue
        key = (moved(p[1]), moved(p[4]), moved(p[5])); rows[key] += 1; names[key] = (p[2], p[3])
with open(out, 'w') as f:
    f.write(head + '\n'); f.write(f"samples {sum(rows.values())}\n")
    for (pc, lr, lr2), c in sorted(rows.items()):
        img, sym = names[(pc, lr, lr2)]
        f.write(f"{pc} {c} {img} {sym} {lr} {lr2}\n")
print(f"{sum(rows.values())} samples in [{t0}, {t1}) ms of {len(raws)} run(s) -> {out}")
