#!/usr/bin/env python3
"""prof_array_origins.py <pcs> <binary> <units dir> [<program.json>] [--top N]: where the arrays of a
profile's tested array accesses come from (docs/receiver_proofs_design.md, "Arrays").

An element read, a length, a store and a push test their receiver unless the compiler knows it for an array
(`ts_array_get_inline` against `ts_array_get_known`). This takes a TSAOT_PROF_PC profile of a build that
keeps its line tables (TSAOT_UNITS_LTO=0, `-gline-tables-only`: the build scripts/prof_ops.py reads), finds
the samples on generated lines with a tested access, and says what defines the receiver local in its
function: a parameter, a field read (and by which guard: none, an object test whose failing side does not
return, a class test whose failing side does), a call's result, an element of another array, a global. A
local with several definitions has them joined with `+`; a copy is followed to what it copies.

The share of a line is the whole access, not its test alone: read it as how hot the accesses of an origin
are. With program.json the fields have their names.
"""
import collections, json, os, re, subprocess, sys

argv = sys.argv[1:]
top = 12
if '--top' in argv:
    k = argv.index('--top'); top = int(argv[k + 1]); del argv[k:k + 2]
if len(argv) not in (3, 4):
    sys.exit(__doc__)
pcf, binary, units = argv[:3]
field_names = {}
if len(argv) == 4:
    prog_json = json.load(open(argv[3]))
    field_names = {f['id']: f.get('name') or f'f{f["id"]}' for f in prog_json.get('fields', [])}

lines = open(pcf).read().split('\n')
slide = int(lines[0].split()[1], 16)
prog = os.path.basename(binary)
cnt = collections.Counter(); total = 0
for l in lines[2:]:
    p = l.split()
    if len(p) < 2:
        continue
    n = int(p[1]); total += n
    if len(p) > 2 and p[2] == prog:
        cnt[int(p[0], 16) - slide] += n

# address -> (unit file, line) of the innermost generated frame
addrs = sorted(cnt)
where = {}
FRAME = re.compile(r'^(\S+) \(in [^)]+\) \(([^:()]+):(\d+)\)$')
for i in range(0, len(addrs), 5000):
    chunk = addrs[i:i + 5000]
    out = subprocess.run(['atos', '-i', '-o', binary, '-l', '0x100000000'] + [hex(a) for a in chunk],
                         capture_output=True, text=True).stdout
    groups = out.split('\n\n')
    for a, g in zip(chunk, groups):
        for fr in g.strip().split('\n'):
            m = FRAME.match(fr.strip())
            if m and m.group(2).endswith('.c') and int(m.group(3)) > 0 and os.path.exists(os.path.join(units, m.group(2))):
                where[a] = (m.group(2), int(m.group(3)))
                break

srcs = {}
def unit(f):
    if f not in srcs:
        srcs[f] = open(os.path.join(units, f), errors='replace').read().split('\n')
    return srcs[f]

HEAD = re.compile(r'^(?:[A-Za-z_][\w \*]*?)\bfn_\d+_\w+\([^;]*\)\s*\{\s*$')
bounds = {}
def function_of(f, ln):
    """(first line, last line) of the function around line `ln` (1-based), cached per start."""
    L = unit(f)
    s = ln - 1
    while s > 0 and not (L[s].startswith(('static ', 'tsv ', 'long long ', 'double ', 'int ', 'void ', 'int32_t ', 'TS_')) and HEAD.match(L[s])):
        s -= 1
    key = (f, s)
    if key not in bounds:
        e = s + 1
        while e < len(L) and L[e] != '}':
            e += 1
        bounds[key] = (s, e)
    return bounds[key]

TESTED = re.compile(r'\bts_array_(get_inline_f64|get_inline|len_fast|push_inline|set_inline_f64|set_inline)\((v\d+)')
KNOWN = re.compile(r'\bts_array_(get_known|len_known|push_known|set_known)\(')

def classify(rhs):
    rhs = rhs.strip()
    if re.fullmatch(r'_p\d+', rhs):
        return ('a parameter', None)
    m = re.fullmatch(r'(v\d+)', rhs)
    if m:
        return ('copy', m.group(1))
    if rhs in ('TS_UNDEFINED', 'TS_NULL'):
        return ('nullish', None)
    fld = re.search(r'\(\(\(Class(\d+)\*\)ts_obj_ptr\(\w+\)\)->f(\d+)\)', rhs)
    if 'ts_get_no_object(' in rhs and fld:
        return ('a field, object test that does not return', int(fld.group(2)))
    if ('ts_get_checked_cold(' in rhs or 'ts_get_cold(' in rhs) and fld:
        return ('a field, class test that returns', int(fld.group(2)))
    if fld and rhs.startswith('(((Class'):
        return ('a field, no test', int(fld.group(2)))
    if 'ts_get_pic' in rhs or 'ts_get(' in rhs or 'ts_get_checked' in rhs:
        m = re.search(r'ts_get\w*\(\w+, (\d+)', rhs)
        return ('a property by name', int(m.group(1)) if m else None)
    m = re.match(r'fn_\d+_(\w+?)(?:_d)?(?:__i|__full|__wide)?\(', rhs)
    if m:
        return ('a call\'s result', m.group(1))
    if re.match(r'ts_array_get_(inline|known|maybe|key)', rhs) or 'ts_array_get' in rhs:
        return ('an element of an array', None)
    if 'GLOBALS[' in rhs:
        return ('a global', None)
    if 'ts_forof_array_source' in rhs:
        return ('a for..of source', None)
    if re.search(r'ts_new_array|ts_array_(slice|map|filter|concat|from|of)\w*\(|ts_str_split|ts_object_keys', rhs):
        return ('a fresh array (runtime)', None)
    if re.search(r'ts_map_get|ts_mapset', rhs):
        return ('a Map\'s value', None)
    if re.search(r'ts_call\w*\(|_f->', rhs):
        return ('a call by value', None)
    return ('other', None)

def origins(f, s, e, local, seen):
    """The kinds that define `local` in the function, copies followed."""
    if local in seen:
        return []
    seen.add(local)
    L = unit(f)
    pat = re.compile(r'^\s*(?:\{ )?' + local + r' = (.+);\s*(?:\})?\s*$')
    out = []
    for i in range(s, e):
        m = pat.match(L[i])
        if not m:
            continue
        kind, detail = classify(m.group(1))
        if kind == 'copy':
            out += origins(f, s, e, detail, seen)
        elif kind != 'nullish':
            out.append((kind, detail))
    return out

tested = collections.Counter(); known = 0; unplaced = 0
by_kind = collections.Counter(); by_detail = collections.defaultdict(collections.Counter)
by_func = collections.defaultdict(collections.Counter)
memo = {}
for a, c in cnt.items():
    w = where.get(a)
    if w is None:
        unplaced += c
        continue
    f, ln = w
    L = unit(f)
    t = L[ln - 1] if 0 < ln <= len(L) else ''
    if KNOWN.search(t):
        known += c
    m = TESTED.search(t)
    if not m:
        continue
    tested[m.group(1)] += c
    s, e = function_of(f, ln)
    key = (f, s, m.group(2))
    if key not in memo:
        o = origins(f, s, e, m.group(2), set())
        kinds = sorted({k for k, _ in o}) or ['nothing found']
        memo[key] = (' + '.join(kinds), o, L[s].split('(')[0].split()[-1])
    kind, o, fname = memo[key]
    by_kind[kind] += c
    by_func[kind][re.sub(r'^fn_\d+_', '', fname)] += c
    for k, d in o:
        if d is not None:
            by_detail[kind][field_names.get(d, d) if isinstance(d, int) else d] += c

t_all = sum(tested.values())
print(f'{total} samples; on a line with a tested array access {t_all} ({100.0 * t_all / total:.2f}%), with a known one {known} '
      f'({100.0 * known / total:.2f}%); generated-code samples without a line {unplaced}')
print('by access: ' + ', '.join(f'{k} {100.0 * v / total:.2f}%' for k, v in tested.most_common()))
print('\n== the receiver is defined by (share of all samples) ==')
for kind, c in by_kind.most_common():
    print(f'{100.0 * c / total:6.2f}%  {kind}')
    d = by_detail[kind].most_common(top)
    if d:
        print('          ' + ', '.join(f'{n} {100.0 * v / total:.2f}' for n, v in d))
    fn = by_func[kind].most_common(6)
    print('          in: ' + ', '.join(f'{n} {100.0 * v / total:.2f}' for n, v in fn))
