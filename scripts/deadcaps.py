#!/usr/bin/env python3
"""deadcaps.py <ir after sroa (json)> [binary pcs...]: the capture parameters (the leading parameters that hold a function's
environment, the module's context for a function of a module) that no function reads: handed from call to call only."""
import json, sys, collections
prog = json.load(open(sys.argv[1]))
fs = {f['id']: f for f in prog['functions']}
OPERANDS = ('obj', 'src', 'lhs', 'rhs', 'operand', 'cond', 'arr', 'index', 'recv', 'key', 'proto', 'inst', 'ret', 'start')
def subs(i): return [b for a, b in i.items() if isinstance(b, list) and b and isinstance(b[0], dict) and 'kind' in b[0]]
def walk(body):
    for i in body:
        yield i
        for b in subs(i): yield from walk(b)
def operands(i):
    """(local, role) for every local the instruction reads; role is ('arg', callee, position) for a direct call's argument"""
    k = i['kind']; out = []
    for key in OPERANDS:
        v = i.get(key)
        if isinstance(v, int) and not isinstance(v, bool): out.append((v, key))
    if k == 'NewDynamic' and isinstance(i.get('callee'), int): out.append((i['callee'], 'callee'))
    direct = i['callee'].get('func') if k == 'Call' and isinstance(i.get('callee'), dict) and i['callee'].get('kind') == 'Direct' else None
    for pos, a in enumerate(i.get('args') or []):
        if isinstance(a, int): out.append((a, ('arg', direct, pos) if direct is not None else 'arg'))
    for c in i.get('captures') or []:
        for a in c.values():
            if isinstance(a, int) and not isinstance(a, bool): out.append((a, 'capture'))
    for spec in i.get('argSpecs') or []:
        for a in spec.values():
            if isinstance(a, int) and not isinstance(a, bool): out.append((a, 'arg'))
    return out
need = set(); passed = collections.defaultdict(set); ncalls_passing = 0
for fid, f in fs.items():
    ncap = f.get('captureCount', 0)
    if not ncap: continue
    caps = {p: pos for pos, p in enumerate(f['params'][:ncap])}
    for i in walk(f['body']):
        if i.get('dst') in caps: need.add((fid, caps[i['dst']]))        # written: keep
        for local, role in operands(i):
            if local not in caps: continue
            if isinstance(role, tuple) and role[1] in fs and role[2] < fs[role[1]].get('captureCount', 0):
                passed[(fid, caps[local])].add((role[1], role[2])); ncalls_passing += 1
            else: need.add((fid, caps[local]))
changed = True
while changed:
    changed = False
    for src, dsts in passed.items():
        if src not in need and any(d in need for d in dsts): need.add(src); changed = True
total = sum(f.get('captureCount', 0) for f in fs.values()); withcap = sum(1 for f in fs.values() if f.get('captureCount', 0))
dead = [(fid, pos) for fid, f in fs.items() for pos in range(f.get('captureCount', 0)) if (fid, pos) not in need]
deadfn = {fid for fid, _ in dead}
print(f'{total} capture parameters in {withcap} functions; {len(dead)} are never read (in {len(deadfn)} functions); a capture is an argument of {ncalls_passing} direct calls')
dead_args = 0
for fid, f in fs.items():
    for i in walk(f['body']):
        if i['kind'] == 'Call' and isinstance(i.get('callee'), dict) and i['callee'].get('kind') == 'Direct':
            c = i['callee']['func']
            if c in fs: dead_args += sum(1 for pos in range(fs[c].get('captureCount', 0)) if (c, pos) not in need)
ncalls = sum(1 for f in fs.values() for i in walk(f['body']) if i['kind'] == 'Call' and isinstance(i.get('callee'), dict) and i['callee'].get('kind') == 'Direct')
print(f'direct call sites: {ncalls}; arguments that are dead captures: {dead_args}')
for name in ('isAssignmentOperator', 'getAssignmentTarget', 'isMatchingReference', 'getTypeAtFlowNode', 'getSymbolOfMeaning', 'tryGetTypeAtPosition', 'getResolvedSymbol', 'getTypeOfSymbol', 'filterType', 'getRegularTypeOfLiteralType', 'getLocals', 'getCombinedNodeFlags'):
    for f in fs.values():
        if (f.get('debugName') or f.get('name')) == name:
            print(f'  {name}: captures {f.get("captureCount", 0)}, needed {[(f["id"], p) in need for p in range(f.get("captureCount", 0))]}')
