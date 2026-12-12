#!/usr/bin/env python3
"""entry_blockers.py <entry log> <binary> <pcs>...: why functions have no entry without a frame, by what it
costs. The log is the analyzer's stderr under TSAOT_ENTRY_SPLIT_LOG=1 (`tsaot program.json emit --units DIR
2> log`); the binary a ThinLTO build of the same program without entries (TSAOT_ENTRY_SPLIT=0), the profile
its TSAOT_PROF_PC run. Prints the samples on the frame instructions of the functions without an entry, grouped
by the kind of instruction their leading part first leaves at (docs/frameless_entry_design.md)."""
import sys, subprocess, bisect, collections, re, os
if len(sys.argv) < 4:
    sys.exit(__doc__)
log, binary = sys.argv[1], sys.argv[2]; pname = os.path.basename(binary)
first = {}; verdict = {}
buf = []
for l in open(log):
    l = l.rstrip()
    m = re.match(r'\[entry\] fn fn_(\d+)(\w*): (.*)', l)
    if m:
        fid = int(m.group(1))
        if '__wide' not in m.group(2):
            lv = [b for b in buf if b.startswith('[entry] leaves at:')]
            np = [b for b in buf if b.startswith('[entry] not pure:')]
            f = lv[0].replace('[entry] leaves at: ', '') if lv else '-'
            if '(text)' in f and np: f += ' ' + np[0].replace('[entry] not pure: ', '')
            first[fid] = f; verdict[fid] = m.group(3)
        buf = []
    else: buf.append(l)
cnt = collections.Counter(); total = 0
for pcf in sys.argv[3:]:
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
frame = collections.Counter(); names = {}
for k in range(0, len(top), 150):
    out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '--disassemble-symbols=' + ','.join(top[k:k+150]), binary], capture_output=True, text=True).stdout
    cur = None
    for l in out.split('\n'):
        m = re.match(r'[0-9a-f]+ <_(fn_(\d+)_\w+)>:', l)
        if m: cur = int(m.group(2)); names.setdefault(cur, m.group(1)); continue
        if re.match(r'[0-9a-f]+ <', l): cur = None; continue
        m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
        if not m or cur is None: continue
        a = int(m.group(1), 16); t = m.group(2); n = cnt.get(a, 0)
        op = t.split()[0]
        if op == 'ret' or (op in ('stp', 'ldp') and '[sp' in t and re.search(r'x(19|2\d|30)|d(8|9|1[0-5])', t)) or re.match(r'(sub|add)\s+sp, sp', t): frame[cur] += n
g = collections.Counter(); ex = collections.defaultdict(list); nf = collections.Counter()
for fid, v in frame.items():
    vd = verdict.get(fid)
    if vd is None or vd.startswith('entry of'): continue
    k = first.get(fid, '-') if 'no return' in vd else ('(' + re.sub(r';.*', '', vd.replace('none (', '')).rstrip(')') + ')')
    g[k] += v; nf[k] += 1; ex[k].append((v, names.get(fid, '?')))
print(f"{total} samples; frame samples of functions without an entry, by first leave:")
for k, v in g.most_common(28):
    e = ', '.join(f"{n.split('_', 2)[2]} {100*x/total:.2f}" for x, n in sorted(ex[k], reverse=True)[:5])
    print(f"  {100*v/total:5.2f}%  {nf[k]:4d} fns  {k:38s} {e}")
