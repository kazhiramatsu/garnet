#!/usr/bin/env python3
"""insnclass.py <binary> <pcs>... : the samples in generated code by the kind of instruction they fall on (the top functions
disassembled): an upper bound for what an analysis that removes that kind of work can save. A sample falls on or just after
the instruction that took the time, so the classes are of the sampled instruction and the one before it."""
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
gen = [(s, n) for s, n in by.most_common() if re.match(r'_fn_\d+_', s)]
gen_total = sum(n for _, n in gen)
top = [s for s, _ in gen[:1500]]
covered = sum(n for _, n in gen[:1500])
text = {}
for k in range(0, len(top), 150):
    out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '--disassemble-symbols=' + ','.join(top[k:k+150]), binary], capture_output=True, text=True).stdout
    for l in out.split('\n'):
        m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
        if m: text[int(m.group(1), 16)] = m.group(2)
def cls(t):
    op = t.split()[0] if t else '?'
    if re.match(r'(scvtf|ucvtf|fcvtzs|fcvtzu|fjcvtzs)$', op): return 'number: int <-> double conversion'
    if re.match(r'(fcmp|fccmp|fcsel)$', op): return 'number: double compare'
    if op == 'fmov': return 'number: move between integer and float registers, float constants'
    if re.match(r'(fadd|fsub|fmul|fdiv|fneg|fabs|fmadd|fmsub|fsqrt|frint)', op): return 'number: double arithmetic'
    if re.search(r'\[x\d+, #0x17\]', t) and op in ('ldrb', 'ldurb'): return 'check: the frozen byte'
    if 'lsr #48' in t or re.search(r'#0xfff[0-9a-f]\b', t) or re.search(r'#-0x[0-9a-f]000000000000', t): return 'check: a value\'s tag'
    if '#0x7fffffffffff' in t: return 'unbox: the pointer mask'
    if op in ('bl', 'blr'): return 'call'
    if op == 'ret' or (op in ('stp', 'ldp') and '[sp' in t and re.search(r'x(19|2\d|30)|d(8|9|1[0-5])', t)) or re.match(r'(sub|add)\s+sp, sp', t): return 'frame: set-up, tear-down, return'
    if op in ('br',): return 'indirect branch (switch)'
    if re.match(r'(b|b\.\w+|cbz|cbnz|tbz|tbnz)$', op): return 'branch'
    if re.match(r'(ldr|ldrb|ldrh|ldrsw|ldur|ldurb|ldp|ldrsb|ldrsh|ldursw)$', op): return 'load'
    if re.match(r'(str|strb|strh|stur|sturb|stp)$', op): return 'store'
    return 'other (arithmetic, moves, compares)'
at = collections.Counter(); prev = collections.Counter(); seen = 0
keys = sorted(text)
index = {a: i for i, a in enumerate(keys)}
for a, n in cnt.items():
    if a not in text: continue
    seen += n
    at[cls(text[a])] += n
    i = index[a]
    prev[cls(text[keys[i - 1]]) if i > 0 else '?'] += n
print(f'{total} samples; generated code {gen_total} ({100*gen_total/total:.1f}%); the top 1500 functions {covered} ({100*covered/total:.1f}%), classified {seen}')
print(f'{"share of all samples":>21s}  {"at":>6s} {"before":>7s}  the instruction sampled / the one before it')
for k in sorted(set(at) | set(prev), key=lambda k: -(at[k] + prev[k])):
    print(f'{"":21s} {100*at[k]/total:6.2f}% {100*prev[k]/total:6.2f}%  {k}')
