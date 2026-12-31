#!/usr/bin/env python3
"""kpi_compare.py MEASURED.tsv BASELINE.tsv: the KPIs of docs/kpi.md against the numbers main has.

BASELINE.tsv has a line for each judged metric: name, value, unit, limit. The limit is how much worse a value may be: `2%`, or a
number of its unit (`0`). Every metric is better when it is smaller, `lies.as_v8` and `lies.loud` apart, which only say where the
rest went. A `bench.*` metric is judged one by one and all together (`bench.all`, the geometric mean of the ratios). Prints a
Markdown table (into the job's summary too) and ends with status 1 when a limit is passed. Counts made by two compilers are not
compared: the baseline names its own."""
import math, os, sys

def rows(p):
    return [l.rstrip("\n").split("\t") for l in open(p) if l.strip() and not l.startswith("#")]

def shown(v, unit):
    v = float(v)
    if unit == "instructions": return f"{v / 1e9:.3f} G" if v >= 1e8 else f"{v / 1e6:.3f} M"
    if unit == "KB": return f"{v / 1024:.1f} MB"
    if unit == "bytes": return f"{v / 1024 / 1024:.2f} MB"
    return f"{v:g} {unit}"

LIMITS = {"hello.memory": "5%", "tsc.memory": "3%", "tsc.instructions": "1%", "hello.instructions": "2%", "hello.size": "2%", "tsc.size": "2%",
          "bench.wrong": "0", "lies.silent": "0", "tsc.wrong": "0"}

def baseline(files):
    print("# What main has, taken on ubuntu-24.04-arm (docs/kpi.md; made by `scripts/kpi.sh baseline`): a metric, its value, its unit, its limit.")
    print("bench.all\t1\tratio\t0.5%"); seen = set()
    for f in files:
        for r in rows(f):
            if r[0] in seen or r[0].startswith("node.") or r[0] in ("lies.as_v8", "lies.loud"): continue
            seen.add(r[0]); limit = LIMITS.get(r[0]) or ("-" if r[0] == "toolchain" else "2%" if r[0].startswith("bench.") else None)
            if limit is None: sys.exit(f"no limit is known for {r[0]}")
            print("\t".join(r[:3] + [limit]))
    return 0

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
        allowed = was * float(limit[:-1]) / 100 if limit.endswith("%") else float(limit)
        verdict = "ok"
        if limit.endswith("%") and unit != "KB" and not same: verdict = "not judged: another compiler"
        elif worse > allowed: verdict = "**WORSE**"; bad.append(name)
        elif worse < 0 and -worse > allowed: verdict = "better"; better.append(name)
        return ratio, verdict
    ratios = []
    for name, r in got.items():
        value, unit = float(r[1]), r[2]
        b = base.get(name)
        if not b:
            table.append((name, "", shown(value, unit), "", "reported")); continue
        ratio, verdict = judge(name, value, float(b[1]), unit, b[3])
        if name.startswith("bench.") and unit == "instructions":
            ratios.append(ratio)
            if verdict in ("ok", "not judged: another compiler"): continue
        table.append((name, shown(b[1], unit), shown(value, unit), f"{(ratio - 1) * 100:+.2f}%" if unit in ("instructions", "KB", "bytes") else f"{value - float(b[1]):+g}", verdict))
    if ratios:
        g = math.exp(sum(map(math.log, ratios)) / len(ratios))
        limit = base.get("bench.all", ["", "1", "", "0.5%"])[3]
        _, verdict = judge("bench.all", g, 1.0, "ratio", limit)
        table.insert(0, (f"bench.all ({len(ratios)} programs)", "1", f"{g:.4f}", f"{(g - 1) * 100:+.2f}%", verdict))
    # a metric of this kind of run that is gone is a hole, not a pass
    kinds = {n.split(".")[0] for n in got}
    for name in base:
        if name not in got and name != "bench.all" and name.split(".")[0] in kinds: bad.append(name); table.append((name, base[name][1], "", "", "**MISSING**"))
    out.append(f"## KPIs\n\nCompiler: {here}" + ("" if same else f" (the baseline's: {there})") + "\n\n| metric | main | here | change | |\n|---|---|---|---|---|")
    out += ["| " + " | ".join(t) + " |" for t in table]
    if better: out.append("\nBetter by more than the limit: " + ", ".join(better) + ". Put the new values into the baseline, or the gain can be lost again unseen.")
    if bad: out.append("\nWorse than the limit: " + ", ".join(bad) + ". docs/kpi.md says what to do.")
    text = "\n".join(out); print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"): open(os.environ["GITHUB_STEP_SUMMARY"], "a").write(text + "\n")
    return 1 if bad else 0

if __name__ == "__main__": sys.exit(main())
