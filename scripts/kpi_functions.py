#!/usr/bin/env python3
"""The KPIs function by function (docs/kpi.md, "Which function"): what a program's bytes and its instructions are made of, so that a
number that got worse comes with the names of what made it worse.

  kpi_functions.py sizes METRIC BINARY          every byte of an ELF program: its functions, its named data, the rest by section
  kpi_functions.py counts METRIC CALLGRIND.OUT  the instructions that each function executed itself (valgrind --tool=callgrind)
  kpi_functions.py beyond START.tsv TSV...      those of TSV without what START, the empty program, has of them: a benchmark's own work
  kpi_functions.py baseline TSV...              what the repository keeps of them (benchmarks/kpi/linux-arm64.functions.tsv)
  kpi_functions.py compare WAS.tsv NOW.tsv      the functions that make the difference, metric by metric

A row is a metric, a function, a value. What a compiler splits off a function (`f.cold`, `f.part.0`) is counted to it."""
import re, subprocess, sys
from collections import defaultdict

# a function smaller than this share of its metric's total is kept in one row with the others like it
KEPT = {"hello.size": 0.00005, "tsc.size": 0.00008, "tsc.instructions": 0.00008, "hello.instructions": 0.0005}
KEPT_OF_A_BENCHMARK = 300   # (instructions: of most of them nearly all is what every program's start takes)
SMALL = "(smaller ones)"

def base(name):
    """The function that a symbol belongs to, without the numbers that the order of the program gives: another string in it
    renumbers them all."""
    name = re.sub(r"(\.(cold|part|isra|constprop|specialized|llvm|lto_priv|str|switch)(\.\d+)*)+(\.\d+)*$|\.\d+$|\._ts_l\w+_\d+$", "", name)
    name = re.sub(r"^fn_\d+_", "fn_#_", name)
    name = re.sub(r"(___module_init_d__part|___class_ctor|___static_init)_\d+", r"\1_#", name)
    return re.sub(r"^(TS_STRLIT|FIELD_NAME|CLASS_FIELDS|ts_class_refused|VT|rx_native|rx_n)_?\d.*", r"\1_#", name)

def run(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout

def sizes(binary):
    """function or object -> bytes; what has no name is `[section]`. The sum is that of the sections that a process maps."""
    sections, of = [], defaultdict(int)
    for line in run("readelf", "-SW", binary).split("\n"):
        m = re.match(r"\s*\[\s*\d+\]\s+(\S+)\s+(\S+)\s+([0-9a-f]+)\s+[0-9a-f]+\s+([0-9a-f]+)\s+[0-9a-f]+\s+(\S*)", line)
        if m and "A" in m[5] and m[2] != "NOBITS": sections.append([m[1], int(m[3], 16), int(m[4], 16), 0])
    seen = set()
    for line in run("nm", "-S", "--defined-only", binary).split("\n"):
        p = line.split(None, 3)
        if len(p) < 4: continue
        at, size, name = int(p[0], 16), int(p[1], 16), p[3]
        if size == 0 or (at, size) in seen: continue
        seen.add((at, size))
        for s in sections:
            if s[1] <= at < s[1] + s[2]:
                of[base(name)] += size; s[3] += size; break
    for name, _, size, named in sections:
        if size - named: of[f"[{name}]"] += size - named
    return of

def counts(path):
    """function -> the instructions that it executed itself"""
    names, of, fn, skip = {}, defaultdict(int), None, False
    for line in open(path, errors="replace"):
        c = line[:1]
        if line.startswith("fn="):
            m = re.match(r"fn=\((\d+)\)(?: (.*))?", line.rstrip("\n"))
            if m[2] is not None: names[m[1]] = m[2]
            fn = m[1]
        elif line.startswith(("cfn=", "cfi=", "cfl=", "cob=")):
            m = re.match(r"cfn=\((\d+)\) (.*)", line.rstrip("\n"))
            if m: names[m[1]] = m[2]
        elif line.startswith("calls="): skip = True       # (the next line is what the called function took)
        elif fn is not None and (c.isdigit() or c in "+-*"):
            if not skip:
                p = line.split()
                if len(p) > 1: of[fn] += int(p[1])
            skip = False
    out = defaultdict(int)
    for k, v in of.items(): out[base(re.sub(r"'\d+$", "", names.get(k, "?")))] += v
    return out

def put(metric, of):
    for name, v in sorted(of.items(), key=lambda x: (-x[1], x[0])):
        if v: print(f"{metric}\t{name}\t{v}")

def read(*paths):
    out = defaultdict(lambda: defaultdict(int))
    for p in paths:
        for line in open(p):
            if line.strip() and not line.startswith("#"):
                metric, name, v = line.rstrip("\n").split("\t"); out[metric][base(name)] += int(v)
    return out

def beyond(start, paths):
    start = next(iter(read(start).values()), {})
    for metric, of in read(*paths).items():
        for name, v in start.items(): of[name] -= v
        put(metric, of)

def small(metric, total):
    return total * KEPT[metric] if metric in KEPT else KEPT_OF_A_BENCHMARK

def baseline(paths):
    print("# What main's KPIs are made of, function by function (docs/kpi.md; made by `scripts/kpi.sh baseline-functions`): a metric, a function, its value.")
    for metric, of in read(*paths).items():
        least, rest, n = small(metric, sum(of.values())), 0, 0
        kept = {}
        for name, v in of.items():
            if (abs(v) >= least or name.startswith("[")) and name != SMALL: kept[name] = v
            else: rest += v; n += 1
        put(metric, kept)
        if rest: print(f"{metric}\t{SMALL}\t{rest}")

def differences(was, now, metric):
    """[(change, name, was, now)], the largest first, and the change of all together"""
    total = sum(was.values()), sum(now.values())
    a, b = dict(was), dict(now)
    if SMALL in a or SMALL in b:
        # a function that only one side names is among the other's smaller ones, unless it is too large for that
        least = small(metric, max(total))
        for x, y in ((a, b), (b, a)):
            for name in [n for n, v in y.items() if n not in x and abs(v) < least * 1.5 and n != SMALL and not n.startswith("[")]: y[SMALL] = y.get(SMALL, 0) + y.pop(name)
    # names with a number in them are numbered by the order of the program: where the exact name is gone they are taken by their kind
    kind = lambda n: re.sub(r"\d+", "#", n)
    for x, y in ((a, b), (b, a)):
        for name in [n for n in x if n not in y and kind(n) != n]: x[kind(name)] = x.get(kind(name), 0) + x.pop(name)
    d = [(b.get(n, 0) - a.get(n, 0), n, a.get(n, 0), b.get(n, 0)) for n in {**a, **b}]
    return sorted((x for x in d if x[0]), key=lambda x: (-abs(x[0]), x[1])), total

def group(name):
    """the part of the runtime, or of the program, that a function's name says it belongs to"""
    if name.startswith("["): return name
    m = re.match(r"(?:ts_)?([a-z]+)", name)
    return m[1] if m else name

def report(was, now, metrics=None, top=15, least=0.001):
    """Markdown: for every metric that changed by more than `least` of itself, what made it"""
    out = []
    for metric in metrics if metrics is not None else now:
        if metric not in was or metric not in now: continue
        d, (a, b) = differences(was[metric], now[metric], metric)
        whole = max(a, 20_000) if metric.startswith("bench.") else max(a, 1)
        if not d or abs(b - a) < least * whole and metrics is None: continue
        up, down = sum(x[0] for x in d if x[0] > 0), sum(x[0] for x in d if x[0] < 0)
        out.append(f"\n### {metric}: {a:,} -> {b:,} ({(b - a) / whole * 100:+.2f}%; {up:+,} and {down:+,})\n\n| function | main | here | change | of all |\n|---|---:|---:|---:|---:|")
        for c, name, x, y in d[:top]: out.append(f"| `{name}` | {x:,} | {y:,} | {c:+,} | {c / whole * 100:+.3f}% |")
        if len(d) > top: out.append(f"| {len(d) - top} others | | | {sum(x[0] for x in d[top:]):+,} | {sum(x[0] for x in d[top:]) / whole * 100:+.3f}% |")
        groups = defaultdict(int)
        for c, name, _, _ in d: groups[group(name)] += c
        g = sorted(groups.items(), key=lambda x: -abs(x[1]))[:10]
        if len(groups) > 3: out.append("\nBy the first word of the name: " + ", ".join(f"{n} {v:+,}" for n, v in g))
    return "\n".join(out)

if __name__ == "__main__":
    cmd, rest = (sys.argv + [""])[1], sys.argv[2:]
    if cmd == "sizes": put(rest[0], sizes(rest[1]))
    elif cmd == "counts": put(rest[0], counts(rest[1]))
    elif cmd == "beyond": beyond(rest[0], rest[1:])
    elif cmd == "baseline": baseline(rest)
    elif cmd == "compare": print(report(read(rest[0]), read(rest[1]), top=int(rest[2]) if len(rest) > 2 else 15) or "no metric changed by more than 0.1%")
    else: sys.exit(__doc__)
