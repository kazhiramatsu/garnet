#!/usr/bin/env python3
"""kpi_compare.py MEASURED.tsv BASELINE.tsv: the KPIs of docs/kpi.md against the numbers main has.

BASELINE.tsv has a line for each judged metric: name, value, unit, limit. The limit is how much worse a value may be: `2%`, a
number of its unit (`0`), or both (`1%+2000`). Every metric is better when it is smaller, `lies.as_v8` and `lies.loud` apart,
which only say where the rest went. A `bench.*` metric is judged by its own work, what it takes beyond the empty program
(`hello.instructions`, which most of them consist of), one by one and all together (`bench.all`, the geometric mean). Prints a
Markdown table (into the job's summary too) and ends with status 1 when a limit is passed. Counts made by two compilers are not
compared: the baseline names its own.

Beside MEASURED.tsv and BASELINE.tsv lie the same by function (`*.functions.tsv`, kpi_functions.py): under the table stands which
functions made a number better or worse, and, of a number that is within its limit, which function in it got worse by more than
HIDDEN of the whole, with something else making up for it."""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kpi_functions

HIDDEN, HIDDEN_OF_A_BUILD = 0.002, 0.01   # (the functions of a build are sampled)

def rows(p):
    return [l.rstrip("\n").split("\t") for l in open(p) if l.strip() and not l.startswith("#")]

def shown(v, unit):
    v = float(v)
    if unit == "instructions": return f"{v / 1e9:.3f} G" if v >= 1e8 else f"{v / 1e6:.3f} M"
    if unit == "KB": return f"{v / 1024:.1f} MB"
    if unit == "bytes": return f"{v / 1024 / 1024:.2f} MB"
    if unit == "seconds": return f"{v:.1f} s"
    return f"{v:g} {unit}"

LIMITS = {"hello.memory": "5%", "tsc.memory": "3%", "tsc.instructions": "0.5%", "hello.instructions": "0.5%", "hello.size": "0.5%", "tsc.size": "0.5%",
          "bench.wrong": "0", "lies.silent": "0", "tsc.wrong": "0", "real.wrong": "0"}
REPORTED = ("lies.as_v8", "lies.loud")

def limit_of(name):
    """how much worse a metric may be; None: it is reported and not judged"""
    if name == "toolchain": return "-"
    if name in LIMITS: return LIMITS[name]
    kind, last = name.split(".")[0], name.split(".")[-1]
    if kind == "node" or name in REPORTED or last in ("seconds", "time_ratio"): return None
    if kind == "bench": return BENCH_LIMIT
    if kind == "build": return {"memory": "5%", "ir": "0.5%", "c": "0.5%"}.get(last, "1%")
    if kind == "real": return {"memory": "5%", "instructions": "0.5%", "size": "0.5%"}[last]
    sys.exit(f"no limit is known for {name}")

def kind(name):
    """what is measured together: a suite that has one of them has all (`build.tsc`, `real.zod`, `bench`)"""
    p = name.split("."); return ".".join(p[:2]) if p[0] in ("build", "real") else p[0]
BENCH_LIMIT, BENCH_ALL_LIMIT = "1%+2000", "0.3%"
OWN = 20_000   # (a benchmark whose own work is a few instructions weighs little in the mean)

def own(rows_, name):
    """what a benchmark takes beyond what every program takes"""
    return float(rows_[name][1]) - float(rows_["hello.instructions"][1])

def allowed(was, limit):
    return sum(was * float(part[:-1]) / 100 if part.endswith("%") else float(part) for part in limit.split("+"))

def baseline(files):
    print("# What main has, taken on ubuntu-24.04-arm (docs/kpi.md; made by `scripts/kpi.sh baseline`): a metric, its value, its unit, its limit.")
    print(f"bench.all\t1\tratio\t{BENCH_ALL_LIMIT}"); seen = set()
    for f in files:
        for r in rows(f):
            limit = limit_of(r[0])
            if r[0] in seen or limit is None: continue
            seen.add(r[0])
            print("\t".join(r[:3] + [limit]))
    return 0

def functions(measured, base, judged, most):
    """the lines that say which function it was (`most`: the benchmarks that did most to the mean of all, where that is worse)"""
    a, b = base[:-4] + ".functions.tsv", measured[:-4] + ".functions.tsv"
    if not os.path.exists(a) or not os.path.exists(b): return [f"\nWhich function it was is not known: no {a if not os.path.exists(a) else b}."]
    was, now = kpi_functions.read(a), kpi_functions.read(b); out, named = [], set(judged)
    if "bench.all" in judged: named |= set(most)
    if judged: out.append("\n## Which functions")
    for m in now:
        if m in named and m in was: out.append(kpi_functions.report(was, now, [m], top=25 if m in judged else 5))
    hidden = []
    for m in now:
        if m in judged or m not in was: continue
        d, (total, _) = kpi_functions.differences(was[m], now[m], m)
        if m.startswith("bench."): total = max(total, OWN)
        # (of a benchmark that does little: the same number of instructions that its limit gives)
        least = max((HIDDEN_OF_A_BUILD if m.startswith("build.") else HIDDEN) * total, 1000 if m.startswith("bench.") else 0)
        hidden += [f"| {m} | `{n}` | {x:,} | {y:,} | {c / total * 100:+.2f}% |" for c, n, x, y in d if c > least and not n.startswith("(")]
    if hidden: out.append(f"\n## Worse inside a number that is within its limit\n\nMore than {HIDDEN:.1%} of the whole each ({HIDDEN_OF_A_BUILD:.0%} of a stage of a build, which is sampled).\n\n| metric | function | main | here | of all |\n|---|---|---:|---:|---:|\n" + "\n".join(hidden[:60]) +
                          (f"\n\n(and {len(hidden) - 60} more)" if len(hidden) > 60 else ""))
    return out

def main():
    if sys.argv[1] == "--baseline": return baseline(sys.argv[2:])
    got = {r[0]: r for r in rows(sys.argv[1])}
    if not os.path.exists(sys.argv[2]):
        print("".join(open(sys.argv[1]))); print(f"no baseline at {sys.argv[2]}: the numbers above are this commit's"); return 1
    base = {r[0]: r for r in rows(sys.argv[2])}
    out, bad, better = [], [], []
    here, there = got.pop("toolchain", ["", "?"])[1], base.pop("toolchain", ["", "?"])[1]
    same = here == there
    table = []
    def judge(name, value, was, unit, limit):
        worse = value - was
        ratio = value / was if was else (1.0 if value == was else math.inf)
        most = allowed(was, limit)
        verdict = "ok"
        if "%" in limit and unit != "KB" and not same: verdict = "not judged: another compiler"
        elif worse > most: verdict = "**WORSE**"; bad.append(name)
        elif worse < 0 and -worse > most: verdict = "better"; better.append(name)
        return ratio, verdict
    ratios, of_bench = [], {}
    for name, r in got.items():
        value, unit = float(r[1]), r[2]
        b = base.get(name)
        if not b:
            table.append((name, "", shown(value, unit), "", "reported")); continue
        if name.startswith("bench.") and unit == "instructions":
            mine, theirs = own(got, name), own(base, name)
            _, verdict = judge(name, mine, max(theirs, 0), unit, b[3])
            of_bench[name] = (max(mine, 0) + OWN) / (max(theirs, 0) + OWN); ratios.append(of_bench[name])
            if verdict not in ("ok", "not judged: another compiler"):
                table.append((f"{name}, its own work", f"{theirs:,.0f}", f"{mine:,.0f}", f"{(mine - theirs) / max(theirs, OWN) * 100:+.2f}%", verdict))
            continue
        ratio, verdict = judge(name, value, float(b[1]), unit, b[3])
        table.append((name, shown(b[1], unit), shown(value, unit), f"{(ratio - 1) * 100:+.2f}%" if unit in ("instructions", "KB", "bytes") else f"{value - float(b[1]):+g}", verdict))
    if ratios:
        g = math.exp(sum(map(math.log, ratios)) / len(ratios))
        limit = base.get("bench.all", ["", "1", "", BENCH_ALL_LIMIT])[3]
        _, verdict = judge("bench.all", g, 1.0, "ratio", limit)
        table.insert(0, (f"bench.all ({len(ratios)} programs)", "1", f"{g:.4f}", f"{(g - 1) * 100:+.2f}%", verdict))
    # a metric of this kind of run that is gone is a hole, not a pass
    kinds = {kind(n) for n in got} | ({f"real.{r[0].split('.')[1]}" for r in base.values() if r[0].startswith("real.")} if "real.wrong" in got else set())
    for name in base:
        if name not in got and name != "bench.all" and kind(name) in kinds: bad.append(name); table.append((name, base[name][1], "", "", "**MISSING**"))
    out.append(f"## KPIs\n\nCompiler: {here}" + ("" if same else f" (the baseline's: {there})") + "\n\n| metric | main | here | change | |\n|---|---|---|---|---|")
    out += ["| " + " | ".join(t) + " |" for t in table]
    if better: out.append("\nBetter by more than the limit: " + ", ".join(better) + ". Put the new values into the baseline, or the gain can be lost again unseen.")
    if bad: out.append("\nWorse than the limit: " + ", ".join(bad) + ". docs/kpi.md says what to do.")
    out += functions(sys.argv[1], sys.argv[2], bad + better, sorted(of_bench, key=of_bench.get)[-8:] if "bench.all" in bad else [])
    text = "\n".join(out); print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"): open(os.environ["GITHUB_STEP_SUMMARY"], "a").write(text + "\n")
    return 1 if bad else 0

if __name__ == "__main__": sys.exit(main())
