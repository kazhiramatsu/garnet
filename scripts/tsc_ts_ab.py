#!/usr/bin/env python3
"""tsc_ts_ab.py <rounds> <projects,comma> <label=binary[;ENV=VALUE...]>...: several tsc-ts builds on one thread
(--singleThreaded, TSAOT_CPUS=1, --noEmit) over the benchmark projects (compiler, vue, hono, zod, playwright), the
libraries tsrs embeds, TSC_TS_CACHE=0. The builds alternate for `rounds` rounds; per project: the median of the
instructions, the minimum of the cycles and of the wall time, each against the first build, and whether every
build printed what the first printed (docs/agent_workflow.md, "Changing tsc-ts").

    scripts/tsc_ts_ab.py 5 compiler,vue base=build/up-base/tsc-ts new=build/up-new/tsc-ts 'knob=build/up-new/tsc-ts;TSC_TS_X=1'

AB_ARGS replaces --singleThreaded (AB_ARGS='--checkers 4': the parent's counts only, a worker's are its own).
The instructions repeat within 0.1% in one run of this and within 0.3% between runs; the cycles need a quiet
machine (`uptime`), and five rounds."""
import sys, subprocess, re, statistics, os
if len(sys.argv) < 4:
    sys.exit(__doc__)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIB = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/tsrs-src-7.1.0-beta.tsrs3/crates/tsrs_vfs/libs"
BENCH = "/Users/hiramatsu/dev/bench-corpora"
CF = "--composite false --incremental false --declaration false --declarationMap false --emitDeclarationOnly false --isolatedDeclarations false --sourceMap false".split()
P = {"compiler": ["-p", ROOT + "/build/typescript_603/source/src/compiler/tsconfig.json"] + CF,
     "vue": ["-p", BENCH + "/vue/tsconfig.bench-noemit.json"], "hono": ["-p", BENCH + "/hono/tsconfig.bench-noemit.json"],
     "zod": ["-p", BENCH + "/zod/tsconfig.json"], "playwright": ["-p", BENCH + "/playwright/tsconfig.json"]}
rounds = int(sys.argv[1]); projects = sys.argv[2].split(","); arms = []
for spec in sys.argv[3:]:
    label, rest = spec.split("=", 1); parts = rest.split(";")
    env = dict(os.environ, TSC_TS_LIB_DIR=LIB, TSC_TS_CACHE="0", TSAOT_CPUS="1")
    for kv in parts[1:]:
        k, v = kv.split("=", 1); env[k] = v
    arms.append((label, os.path.abspath(parts[0]) if not parts[0].startswith("/") else parts[0], env))
extra = os.environ.get("AB_ARGS", "--singleThreaded").split()
for proj in projects:
    res = {a[0]: [] for a in arms}; outs = {}
    for r in range(rounds):
        for label, binary, env in arms:
            run = subprocess.run(["/usr/bin/time", "-l", binary] + P[proj] + ["--noEmit", "--pretty", "false"] + extra, env=env, capture_output=True, text=True)
            e = run.stderr
            num = lambda pat: float(re.search(pat, e).group(1))
            res[label].append((num(r"(\d+)\s+instructions retired"), num(r"(\d+)\s+cycles elapsed"), num(r"([\d.]+) real"), num(r"(\d+)\s+maximum resident set size")))
            outs.setdefault(label, (run.stdout, run.returncode))
    base = None; same = all(outs[a[0]] == outs[arms[0][0]] for a in arms)
    print(f"== {proj} ({'outputs identical' if same else 'OUTPUTS DIFFER'}, {len(outs[arms[0][0]][0].splitlines())} lines)")
    for label, _, _ in arms:
        rs = res[label]; insn = statistics.median(r[0] for r in rs); cyc = min(r[1] for r in rs); wall = min(r[2] for r in rs); rss = statistics.median(r[3] for r in rs)
        if base is None: base = (insn, cyc)
        print(f"  {label:14s} insn {insn/1e9:8.3f} G ({100*(insn/base[0]-1):+6.2f}%)  cycles(min) {cyc/1e9:7.3f} G ({100*(cyc/base[1]-1):+6.2f}%)  wall(min) {wall:5.2f} s  rss {rss/1048576:6.0f} MB")
