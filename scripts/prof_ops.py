#!/usr/bin/env python3
"""prof_ops.py <pcs> <binary> <units dir> [--shapes N]: a TSAOT_PROF_PC profile by the kind of operation
the sampled line of generated C is (docs/agent_workflow.md, "Profiling one phase of a run").

The emitter writes one IR instruction a line, so the line a sample resolves to says what the program was doing
there: a field load, a guarded field load, an element read, a call of a generated function, a function's entry
or exit. The binary must keep its line tables through the link: a unit build with TSAOT_UNITS_LTO=0 and
TSAOT_NATIVE_CC='cc -O2 -gline-tables-only -fno-omit-frame-pointer' (the build prof_pc.py reads). A sample is on
the instruction after the one that waited, so a line's share includes the wait for the line before it: read the
kinds, not single lines. The runtime's samples are grouped by what the function is for.

--shapes N also prints the N most sampled line shapes (digits and locals replaced), the raw material of a kind."""
import re, sys, subprocess, collections, os
argv = sys.argv[1:]
nshapes = 0
if '--shapes' in argv:
    k = argv.index('--shapes'); nshapes = int(argv[k + 1]); del argv[k:k + 2]
if len(argv) != 3:
    sys.exit(__doc__)
pcf, binary, units = argv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
lines = open(pcf).read().split('\n'); slide = int(lines[0].split()[1], 16); prog = os.path.basename(binary)
cnt = collections.Counter(); outside = collections.Counter(); total = 0
for l in lines[2:]:
    p = l.split()
    if len(p) < 2: continue
    n = int(p[1]); total += n
    if len(p) > 2 and p[2] and p[2] != prog:
        outside[p[3].split('+')[0] if len(p) > 3 else '?'] += n; continue
    cnt[int(p[0], 16) - slide] += n
addrs = [hex(a) for a in cnt]; res = {}
for i in range(0, len(addrs), 10000):
    chunk = addrs[i:i + 10000]
    out = subprocess.run(['atos', '-o', binary, '-l', '0x100000000'] + chunk, capture_output=True, text=True).stdout.split('\n')
    for a, r in zip(chunk, out): res[int(a, 16)] = r
srcs = {}
def text(f, ln):
    if f not in srcs:
        p = os.path.join(units, f)
        srcs[f] = open(p, errors='replace').read().split('\n') if os.path.exists(p) else None
    L = srcs[f]
    if L is None: return None
    return L[ln - 1].strip() if 0 < ln <= len(L) else ''

# The kinds of a generated line, first match first.
GEN = [
    ('function entry / exit (frame)', r'^\}$|^$|^(static )?(tsv|int|double|long long|int32_t|void) fn_\d+_\w+\(.*\)\s*\{$|^/\* src:'),
    ('allocation (object, array, closure, string)', r'ts_new_\w+|new_array_lit|ts_closure_new|ts_make_closure|ts_alloc_|hobj\d+\)->f\d+ = |ts_str_concat|ts_sb_|ts_template'),
    ('typed store: frozen test', r'ts_store_frozen'),
    ('write barrier', r'ts_write_barrier|ts_array_remember|ts_gc_remember'),
    ('Map / Set call', r'ts_map_\w+\(|ts_set_(add|has|delete)\w*\(|ts_mapset_|ts_weakmap_|ts_weakset_'),
    ('call of a generated function', r'\bfn_\d+_\w+\('),
    ('call by value / method lookup', r'ts_call\w*\(|ts_method_lookup|ts_dynamic_method|_ts_msic|_f->env|ts_invoke|ts_new_dyn|_vo->cls'),
    ('field load, guarded (object test, class test)', r'TS_RT_UNLIKELY\(!ts_is_obj\(\w+\).*\? .*ts_get_checked_cold'),
    ('instanceof / class test', r'ts_is_obj\(\w+\) && \(\{ uint32_t _ci|ts_instance_of|_ci - '),
    ('property by name (PIC, dynamic key)', r'ts_get_pic|ts_set_pic|ts_get\(|ts_set\(|ts_get_checked|ts_get_key|ts_set_key|ts_has_|ts_get_dyn|ts_set_dyn|ts_delete'),
    ('typed array element', r'ts_ta_\w+|_tah\d+'),
    ('array element / length / push', r'ts_array_\w+|ts_forof_|ts_arr_'),
    ('string operation', r'ts_str_\w+|ts_eq_str\w*|ts_string_\w+|ts_strcat|ts_substr'),
    ('field store', r'^\(\(Class\d+\*\)ts_obj_ptr\(\w+(\.\w+)?\)\)->f\d+ = '),
    ('field load, plain', r'= \(\(\(Class\d+\*\)ts_obj_ptr\(\w+(\.\w+)?\)\)->f\d+\);$'),
    ('number conversion (ToInt32, double)', r'ts_to_int32|ts_to_num|ts_number_coerce|ts_num_nonnan|ts_num\('),
    ('switch', r'^switch \('),
    ('branch (if, loop test)', r'^if \(|^\} else|^for \(|^while \(|break;|continue;|goto '),
    ('return', r'^return\b'),
    ('equality / truthiness of a value', r'ts_strict_eq|ts_eq\w*\(|ts_truthy\w*|ts_loose_eq|ts_typeof|ts_is_\w+\('),
    ('integer / bit arithmetic', r'_bw\d+|\(int32_t\)|\(uint32_t\)|^\w+ = \(\w+ [-+*<>=!&|^]+ \w+\);$|^\w+ = \(!?\(?\w+'),
    ('copy / constant / global', r'^\w+(\.\w+)? = \w+(\.\w+)?;$|^\w+ = -?[\d.]+;$|GLOBALS\[|TS_UNDEFINED|TS_NULL|TS_TRUE|TS_FALSE|^_a\[\d+\] = |ts_str_v\(|TS_BOX'),
]
GEN = [(k, re.compile(p)) for k, p in GEN]
# What a runtime function is for, by its name.
RT = [
    ('collector (mark, scan, sweep, promote)', r'^gc_(mark|scan|sweep|promote|young_collect|full|visit|remember|card|root|trace|drain|finish|free|reclaim|collect)|^ts_gc_collect|^gc_.*_(young|full)$|^ts_gc_'),
    ('allocation', r'^gc_(alloc|space|payload|cell|young_cell|young_class|block|owned|page|pretenure|site)|^ts_new_|^new_|^_?mi_|^ts_alloc|^ts_string_alloc|^array_ensure_cap|^gc_'),
    ('Map / Set', r'^ts_map_|^ts_set_(add|has|delete|clear)|^map_|^mapset_|^set_|^ts_mapset_|^ts_weak'),
    ('strings', r'^ts_str|^strhash|^ts_string|^ts_u16_|^ts_decode|^td_|^ts_utf|^ts_sb_|^ts_eq_str|^ts_intern|^nh_utf8'),
    ('arrays', r'^ts_array|^array_|^ts_arr_|^ts_forof|^ts_ta_|^ts_typed'),
    ('properties, shapes, inline caches', r'^ts_get|^ts_set|^prop_|^shape_|^lookup_prop|^ts_has|^ts_define|^ts_lit_store|^class_field|^ts_method|^ts_delete|^props_'),
    ('host: files, workers, output', r'^nh_|^ts_worker|^ts_arena|^ts_publish|^publish_|^ih_|^ts_fs_|^ts_process'),
    ('calls, closures, coroutines', r'^ts_call|^ts_closure|^ts_coro|^ts_promise|^ts_microtask|^ts_invoke'),
]
RT = [(k, re.compile(p)) for k, p in RT]
gen = collections.Counter(); rt = collections.Counter(); shapes = collections.Counter()
ex = collections.defaultdict(collections.Counter); rtex = collections.defaultdict(collections.Counter)
unresolved = 0; gen_total = 0; rt_total = 0
for a, c in cnt.items():
    m = re.match(r'(\S+) \(in [^)]+\)(?: \(([^:]+):(\d+)\))?', res.get(a, ''))
    if not m: unresolved += c; continue
    sym, f, ln = m.group(1), m.group(2), int(m.group(3) or 0)
    t = text(f, ln) if f else None
    if t is None or not re.match(r'fn_\d+_', sym):
        if re.match(r'fn_\d+_', sym):       # generated code the line table has no line for: the compiler's own
            gen_total += c; gen['function entry / exit (frame)'] += c; continue
        rt_total += c
        for k, p in RT:
            if p.search(sym): rt[k] += c; rtex[k][sym] += c; break
        else: rt['other runtime'] += c; rtex['other runtime'][sym] += c
        continue
    gen_total += c
    shape = re.sub(r'\b[vd]N\b', 'x', re.sub(r'\d+', 'N', t))[:120]
    shapes[shape] += c
    for k, p in GEN:
        if p.search(t): gen[k] += c; ex[k][shape] += c; break
    else: gen['other'] += c; ex['other'][shape] += c
out = sum(outside.values())
print(f"{total} samples: generated code {100*gen_total/total:.1f}%, runtime {100*rt_total/total:.1f}%, system libraries {100*out/total:.1f}%, unresolved {100*unresolved/total:.1f}%")
print("\n== generated code, by the kind of line (% of all samples) ==")
for k, c in gen.most_common():
    e = ex[k].most_common(1)
    print(f"{100*c/total:6.2f}%  {k:48s} {('| ' + e[0][0][:70]) if e and k != 'function entry / exit (frame)' else ''}")
print("\n== runtime, by what the function is for ==")
for k, c in rt.most_common():
    print(f"{100*c/total:6.2f}%  {k:42s} | " + ', '.join(f"{s} {100*n/total:.2f}" for s, n in rtex[k].most_common(5)))
print("\n== system libraries ==")
for s, c in outside.most_common(8): print(f"{100*c/total:6.2f}%  {s}")
if nshapes:
    print(f"\n== the {nshapes} most sampled line shapes ==")
    for s, c in shapes.most_common(nshapes): print(f"{100*c/total:6.2f}%  {s}")
