#!/usr/bin/env python3
"""framefns.py <binary> <pcs>...: the generated functions by the samples on their frame set-up and tear-down, with their size,
their call sites and how many of those are the runtime's slow paths."""
import sys, subprocess, bisect, collections, re, os
binary = sys.argv[1]; prog = os.path.basename(binary)
cnt = collections.Counter(); total = 0
for pcf in sys.argv[2:]:
    lines = open(pcf).read().split('\n'); slide = int(lines[0].split()[1], 16)
    for l in lines[2:]:
        p = l.split()
        if len(p) < 2: continue
        n = int(p[1]); total += n
        if len(p) > 2 and p[2] and p[2] != prog: continue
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
top = [s for s, n in by.most_common() if re.match(r'_fn_\d+_', s)][:900]
rows = {}
for k in range(0, len(top), 150):
    out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '--disassemble-symbols=' + ','.join(top[k:k+150]), binary], capture_output=True, text=True).stdout
    cur = None
    for l in out.split('\n'):
        m = re.match(r'[0-9a-f]+ <(.*)>:', l)
        if m: cur = m.group(1); rows[cur] = [0, 0, 0, 0, 0, 0]; continue   # insns, frame samples, all samples, calls, slow calls, saved pairs
        m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
        if not m or cur is None: continue
        a = int(m.group(1), 16); t = m.group(2); r = rows[cur]; n = cnt.get(a, 0)
        r[0] += 1; r[2] += n
        op = t.split()[0]
        frame = op == 'ret' or (op in ('stp', 'ldp') and '[sp' in t and re.search(r'x(19|2\d|30)|d(8|9|1[0-5])', t)) or re.match(r'(sub|add)\s+sp, sp', t)
        if frame: r[1] += n
        if op == 'stp' and '[sp' in t and re.search(r'x(19|2\d)|d(8|9|1[0-5])', t): r[5] += 1
        if op in ('bl', 'blr'):
            r[3] += 1
            if re.search(r'<_(ts_throw|ts_truthy|ts_get_checked|ts_array_get_key|ts_number_coerce|ts_to_|ts_set\b|ts_strict_eq_slow|ts_typeof|ts_ta_|ts_get_pic_checked_slow|ts_abort|___stack_chk)', t): r[4] += 1
fr = sum(r[1] for r in rows.values())
print(f'{total} samples; frame instructions in the top {len(rows)} generated functions: {fr} ({100*fr/total:.1f}%)')
only_slow = sum(r[1] for r in rows.values() if r[3] == r[4]); leaf = sum(r[1] for r in rows.values() if r[3] == 0)
print(f'  in functions whose every call site is a slow path of the runtime: {100*only_slow/total:.2f}%  (with no call site at all: {100*leaf/total:.2f}%)')
for lim in (60, 150, 400, 1000):
    part = sum(r[1] for r in rows.values() if r[0] <= lim)
    print(f'  in functions of at most {lim} instructions: {100*part/total:.2f}%')
print('  samples  frame  insns calls slow saved  function')
for s, r in sorted(rows.items(), key=lambda kv: -kv[1][1])[:26]:
    print(f'  {100*r[2]/total:6.2f}% {100*r[1]/total:5.2f}% {r[0]:6d} {r[3]:5d} {r[4]:4d} {r[5]:5d}  {s[1:]}')
