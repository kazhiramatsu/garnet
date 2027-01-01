#!/usr/bin/env python3
"""aot_compare_table.py WORK WHO...: the table of scripts/aot_compare.sh, and WORK/results.tsv: who, a metric, the median, the smallest, the runs."""
import os, statistics, sys

NAMES = {"node": "Node (JIT)", "garnet": "garnet", "garnet-plain": "garnet, the program's own entry", "bun": "Bun, `bun compile`", "bun-jit": "Bun, `bun build --compile --bytecode` (JIT)", "perry": "Perry"}

def rows(path):
    out = {}
    if os.path.exists(path):
        for line in open(path, errors="replace"):
            k, _, v = line.rstrip("\n").partition("\t"); out.setdefault(k, []).append(v)
    return out

def main():
    work, who = sys.argv[1], sys.argv[2:]
    data, results = {}, open(os.path.join(work, "results.tsv"), "w")
    for w in who:
        data[w] = {**rows(f"{work}/{w}/build.tsv"), **rows(f"{work}/runs/{w}/tsv")}
        for k, vs in data[w].items():
            try: xs = [float(v) for v in vs]
            except ValueError: results.write(f"{w}\t{k}\t{vs[0]}\n"); continue
            results.write(f"{w}\t{k}\t{statistics.median(xs):g}\t{min(xs):g}\t{len(xs)}\n")
    def of(w, k, scale=1.0, digits=2):
        try: return f"{statistics.median(float(v) for v in data[w][k]) * scale:,.{digits}f}"
        except (KeyError, ValueError, statistics.StatisticsError): return "-"
    out = ["| | version | build | its memory | program | `--version` | check | its CPU | its memory | instructions | right |", "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
    for w in who:
        version = open(f"{work}/{w}/version").read().split("\n")[0].strip() if os.path.exists(f"{work}/{w}/version") else ""
        status = data[w].get("build.status", ["?"])[0]
        right = data[w].get("right", ["does not build: " + data[w].get("build.said", ["status " + status])[0].replace("|", "/") if status != "0" else "not run"])[0]
        out.append(f"| {NAMES.get(w, w)} | {version} | {of(w, 'build.wall', 1, 1)} s | {of(w, 'build.memory', 1 / 1024, 0)} MB | {of(w, 'size', 1 / 2**20, 1)} MB | {of(w, 'start', 1000, 1)} ms | "
                   f"{of(w, 'check.wall')} s | {of(w, 'check.cpu')} s | {of(w, 'check.memory', 1 / 1024, 0)} MB | {of(w, 'check.instructions', 1e-9)} G | {right} |")
    text = "\n".join(out); print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"): open(os.environ["GITHUB_STEP_SUMMARY"], "a").write("## tsc-ts, compiled\n\n" + text + "\n")

main()
