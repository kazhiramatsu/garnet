#!/usr/bin/env python3
"""entrypot.py <ir after sroa (json)> <binary> <pcs>...: how much of the samples on frame instructions is in functions that
have a return reachable from their entry through instructions that change nothing (loads, tests, copies of locals), the bound
of an entry without a frame for them. A loop's body counts once (its back edge leaves the entry)."""
import sys, json, subprocess, bisect, collections, re, os
prog = json.load(open(sys.argv[1])); binary = sys.argv[2]; pname = os.path.basename(binary)
fs = {f['id']: f for f in prog['functions']}
PURE = {'Const', 'Copy', 'LoadField', 'LoadGlobal', 'BinOp', 'UnOp', 'ArrayLen', 'StringLen', 'LoadIndex', 'HasField'}
def subs(i): return [b for a, b in i.items() if isinstance(b, list) and b and isinstance(b[0], dict) and 'kind' in b[0]]
def pure_leaf(f, limit=40):
    n = [0]
    def ok(body):
        for i in body:
            n[0] += 1
            k = i['kind']
            if k == 'If':
                if not ok(i['thenBody']) or not ok(i['elseBody']): return False
            elif k == 'Return': pass
            elif k not in PURE: return False
            elif i.get('dst') in f['params']: return False
        return True
    return (not f['isAsync'] and not f['isGenerator'] and f.get('restParam') is None and ok(f['body']) and n[0] <= limit)
LEAF = {fid for fid, f in fs.items() if pure_leaf(f)}
def analyze(f, calls_pure):
    params = set(f['params']); size = [0]
    def step(i):
        k = i['kind']; size[0] += 1
        if k == 'Return': return {'ret'}
        if k == 'Break': return {('break', i['up'])}
        if k == 'Continue': return {('continue', i['up'])}
        if k == 'If': return seq(i['thenBody']) | seq(i['elseBody'])
        if k == 'Loop':
            e = seq(i['condBody']); out = e - {'fall'}
            if 'fall' in e:
                out.add('fall')                       # the condition may be false
                for x in seq(i['body']):
                    if x == 'fall': out.add('bail')   # the back edge
                    elif isinstance(x, tuple):
                        kind, up = x
                        if up == 0: out.add('fall' if kind == 'break' else 'bail')
                        else: out.add((kind, up - 1))
                    else: out.add(x)
            return out
        if k in PURE: return {'bail'} if i.get('dst') in params else {'fall'}
        if calls_pure and k == 'Call' and i['callee'].get('kind') == 'Direct' and i['callee'].get('func') in LEAF: return {'fall'}
        size[0] -= 1
        return {'bail'}
    def seq(body):
        exits = set()
        for i in body:
            e = step(i); exits |= e - {'fall'}
            if 'fall' not in e: return exits
        exits.add('fall'); return exits
    e = seq(f['body'])
    return ('ret' in e or 'fall' in e), ('bail' in e), size[0]
def has_calls(f):
    def w(body):
        for i in body:
            if i['kind'] in ('Call', 'CallBuiltin', 'CallBuiltinStatic', 'CallSpread', 'AllocObject', 'AllocArray', 'AllocClosure', 'NewMap', 'NewSet', 'NewDynamic'): return True
            if any(w(b) for b in subs(i)): return True
        return False
    return w(f['body'])
# the profile: frame samples by function id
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
top = [s for s, n in by.most_common() if re.match(r'_fn_\d+_', s)][:1200]
frame = collections.Counter(); allsamp = collections.Counter()
for k in range(0, len(top), 150):
    out = subprocess.run(['objdump', '-d', '--no-show-raw-insn', '--disassemble-symbols=' + ','.join(top[k:k+150]), binary], capture_output=True, text=True).stdout
    cur = None
    for l in out.split('\n'):
        m = re.match(r'[0-9a-f]+ <_fn_(\d+)_', l)
        if m: cur = int(m.group(1)); continue
        if re.match(r'[0-9a-f]+ <', l): cur = None; continue
        m = re.match(r'\s*([0-9a-f]+):\s+(.*)', l)
        if not m or cur is None: continue
        a = int(m.group(1), 16); t = m.group(2); n = cnt.get(a, 0)
        allsamp[cur] += n
        op = t.split()[0]
        if op == 'ret' or (op in ('stp', 'ldp') and '[sp' in t and re.search(r'x(19|2\d|30)|d(8|9|1[0-5])', t)) or re.match(r'(sub|add)\s+sp, sp', t): frame[cur] += n
tf = sum(frame.values())
print(f'{total} samples; on frame instructions of the top {len(top)} generated symbols: {100*tf/total:.2f}%; pure leaves in the program: {len(LEAF)}')
for calls_pure in (False, True):
    for lim in (12, 30, 80, 10**9):
        el = 0; n = 0; rows = []
        for fid, v in frame.items():
            f = fs.get(fid)
            if not f or f['isAsync'] or f['isGenerator'] or f.get('restParam') is not None: continue
            ret, bail, size = analyze(f, calls_pure)
            if ret and bail and size <= lim and has_calls(f): el += v; n += 1; rows.append((v, fid, size))
        print(f'  calls of pure leaves {"count as pure" if calls_pure else "leave the entry":16s} entry of at most {lim if lim < 10**9 else "any":>3} instructions: {n:4d} functions, {100*el/total:5.2f}% of the samples are their frames')
    rows.sort(reverse=True)
    print('   ', ', '.join(f"{(fs[fid].get('debugName') or fs[fid].get('name') or '?')}({size}) {100*v/total:.2f}%" for v, fid, size in rows[:14]))
not_el = sorted(((v, fid) for fid, v in frame.items() if fid in fs and not (lambda r: r[0] and r[1])(analyze(fs[fid], True))), reverse=True)[:14]
print('  not eligible:', ', '.join(f"{(fs[fid].get('debugName') or fs[fid].get('name') or '?')} {100*v/total:.2f}%" for v, fid in not_el))
