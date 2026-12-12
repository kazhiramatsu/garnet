#!/usr/bin/env python3
"""framecensus.py <binary> <pcs>...: the generated functions a TSAOT_PROF_PC profile sampled, by the shape of
their entry: the frame set up within the first two instructions (every call pays it), after a test (shrink
wrapped), or none; by the register pairs saved; by size. With the samples in each group and the samples on its
frame instructions (docs/frameless_entry_design.md, "The setting"). A ThinLTO build has the symbols this needs."""
import sys, subprocess, bisect, collections, re, os
if len(sys.argv) < 3:
    sys.exit(__doc__)
binary = sys.argv[1]; pname = os.path.basename(binary)
cnt = collections.Counter(); total = 0
for pcf in sys.argv[2:]:
    lines = open(pcf).read().split('\n'); slide = int(lines[0].split()[1], 16)
    for l in lines[2:]:
        p = l.split()
        if len(p) < 2: continue
        n = int(p[1]); total += n
        if len(p) > 2 and p[2] and p[2] != pname: continue
        cnt[int(p[0], 16) - slide] += n
syms = []
for l in subprocess.run(['nm', '-n', binary], capture_output=True, text=True).stdout.split('\n'):
    p = l.split()
    if len(p) == 3 and p[1] in 'tT': syms.append((int(p[0], 16), p[2]))
syms.sort(); addrs = [a for a, _ in syms]
by = collections.Counter()
for a, n in cnt.items():
    i = bisect.bisect_right(addrs, a) - 1
    if i >= 0: by[syms[i][1]] += n
top = [s for s, n in by.most_common() if re.match(r'_fn_\d+_', s)][:1500]
info = {}
for k in range(0, len(top), 150):
    out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '--disassemble-symbols=' + ','.join(top[k:k+150]), binary], capture_output=True, text=True).stdout
    cur = None
    for l in out.split('\n'):
        m = re.match(r'[0-9a-f]+ <(_fn_\d+_\w+)>:', l)
        if m:
            cur = m.group(1); info[cur] = dict(n=0, samples=0, frame=0, first_frame=None, pairs=0, calls=0, rets=0, entry_samples=0); continue
        if re.match(r'[0-9a-f]+ <', l): cur = None; continue
        m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
        if not m or cur is None: continue
        a = int(m.group(1), 16); t = m.group(2); n = cnt.get(a, 0); d = info[cur]
        op = t.split()[0]
        isframe = op == 'ret' or (op in ('stp', 'ldp', 'str', 'ldr') and '[sp' in t and re.search(r'\b(x19|x2\d|x30|d8|d9|d1[0-5])\b', t.split('[')[0])) or bool(re.match(r'(sub|add)\s+sp, sp', t))
        if isframe and op in ('stp', 'str', 'sub') and d['first_frame'] is None: d['first_frame'] = d['n']
        if op == 'stp' and '[sp' in t and re.search(r'\b(x19|x2\d|x30|d8|d9|d1[0-5])\b', t.split('[')[0]) and d['rets'] == 0 and d['calls'] == 0: d['pairs'] += 1
        if op in ('bl', 'blr'): d['calls'] += 1
        if op == 'ret': d['rets'] += 1
        d['samples'] += n
        if isframe: d['frame'] += n
        d['n'] += 1
sh = collections.defaultdict(lambda: [0, 0, 0])
for s, d in info.items():
    k = 'no frame' if d['first_frame'] is None else 'frame at the first instructions (<=2)' if d['first_frame'] <= 2 else 'frame after a test (shrink-wrapped)'
    b = sh[k]; b[0] += 1; b[1] += d['samples']; b[2] += d['frame']
print(f"{total} samples; {len(info)} generated functions")
for k, b in sorted(sh.items()): print(f"  {k:42s} {b[0]:5d} functions, samples {100*b[1]/total:5.2f}%, on frame instructions {100*b[2]/total:5.2f}%")
pp = collections.defaultdict(lambda: [0, 0, 0])
for s, d in info.items():
    if d['first_frame'] is None: continue
    b = pp[min(d['pairs'], 8)]; b[0] += 1; b[1] += d['samples']; b[2] += d['frame']
print("  by register pairs saved at the entry (x29/x30 among them):")
for k, b in sorted(pp.items()): print(f"    {k} pairs: {b[0]:5d} functions, samples {100*b[1]/total:5.2f}%, frames {100*b[2]/total:5.2f}%")
sz = collections.defaultdict(lambda: [0, 0, 0])
for s, d in info.items():
    k = '<=50' if d['n'] <= 50 else '51-150' if d['n'] <= 150 else '151-400' if d['n'] <= 400 else '401-1000' if d['n'] <= 1000 else '>1000'
    b = sz[k]; b[0] += 1; b[1] += d['samples']; b[2] += d['frame']
print("  by size (instructions):")
for k in ('<=50', '51-150', '151-400', '401-1000', '>1000'):
    b = sz[k]; print(f"    {k:9s} {b[0]:5d} functions, samples {100*b[1]/total:5.2f}%, frames {100*b[2]/total:5.2f}%")
