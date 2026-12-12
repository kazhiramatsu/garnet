#!/usr/bin/env python3
"""tsc_ts_wall.py <rounds> <projects,comma> <label=binary[;ENV=VALUE...]>...: the wall clock of a default run
(every core, --noEmit) of several tsc-ts builds over the benchmark projects, from each run's own timeline
(TSC_TS_TIMELINE=1: milliseconds since the executable was loaded; /usr/bin/time rounds to 10 ms). The builds
alternate for `rounds` rounds, the start rotated. Per project and build: the minimum and the median of the
marks that cut a run into its phases, and of its end:

    parse    "parse done": every file parsed and bound by the parse threads
    check    the first checker thread starts checking (the program built, published, the threads forked)
    exit     "main exit"

    scripts/tsc_ts_wall.py 15 compiler,hono base=build/up-base/tsc-ts new=build/up-new/tsc-ts

WALL_ARGS adds arguments (WALL_ARGS='--checkers 4'). A quiet machine (`uptime`), fifteen rounds or more: the
minimum is the run nothing disturbed, the median says how often something did
(docs/agent_workflow.md, "Changing tsc-ts")."""
import os, re, statistics, subprocess, sys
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
    env = dict(os.environ, TSC_TS_LIB_DIR=os.environ.get("TSC_TS_LIB_DIR", LIB), TSC_TS_CACHE="0", TSC_TS_TIMELINE="1")
    for kv in parts[1:]:
        k, v = kv.split("=", 1); env[k] = v
    arms.append((label, os.path.abspath(parts[0]), env))
extra = os.environ.get("WALL_ARGS", "").split()
MARKS = [("parse", re.compile(r"^@([\d.]+) main parse done", re.M)),
         ("check", re.compile(r"^@([\d.]+) c\d+ checking", re.M)),
         ("exit", re.compile(r"^@([\d.]+) main exit", re.M))]
for proj in projects:
    res = {a[0]: {m: [] for m, _ in MARKS} for a in arms}; outs = {}
    for r in range(rounds):
        for k in range(len(arms)):
            label, binary, env = arms[(k + r) % len(arms)]
            run = subprocess.run([binary] + P[proj] + ["--noEmit", "--pretty", "false"] + extra, env=env, capture_output=True, text=True)
            for m, pat in MARKS:
                found = [float(x) for x in pat.findall(run.stderr)]
                if found:
                    res[label][m].append(min(found) if m == "check" else found[-1])
            outs.setdefault(label, (run.stdout, run.returncode))
    same = all(outs[a[0]] == outs[arms[0][0]] for a in arms)
    print(f"== {proj} ({'outputs identical' if same else 'OUTPUTS DIFFER'}, {len(outs[arms[0][0]][0].splitlines())} lines)")
    base = None
    for label, _, _ in arms:
        cells = []
        for m, _ in MARKS:
            v = res[label][m]
            cells.append(f"{m} {min(v):6.1f} / {statistics.median(v):6.1f}" if v else f"{m}      - /      -")
        ex = res[label]["exit"]
        if ex and base is None:
            base = (min(ex), statistics.median(ex))
        rel = f"  exit against the first: {100 * (min(ex) / base[0] - 1):+5.1f}% / {100 * (statistics.median(ex) / base[1] - 1):+5.1f}%" if ex and base else ""
        print(f"  {label:12s} " + "   ".join(cells) + "  (min / median ms)" + rel)
