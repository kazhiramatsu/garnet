#!/usr/bin/env python3
"""Type-check real projects with several TypeScript compilers and compare their times (README.md, "Performance").

    python3 scripts/compare_typecheck.py \
        --tool garnet=build/readme-pgo/tsc-ts --tool "node=node <tsc-ts>/packages/tsc-ts/dist/tsc-ts/src/main.js" \
        --tool tsgo=<path>/tsgo --tool tsrs=<path>/tsrs --tsc-ts garnet,node --tsc-ts-libs <dir with lib.es5.d.ts> \
        --typescript <TypeScript 6.0.3 checkout> --corpora <dir with vue, hono, zod, playwright> \
        [--rounds 11] [--projects compiler,vue,hono,zod,playwright] [--shapes default,one] [--json out.json]

Every tool type-checks every project in the shapes --shapes names: `default`, the tool as it starts; `one`, with
`--singleThreaded`; and `four`, with `--checkers 4` (tsgo's and tsrs's default). A run is a new process in the project's directory: `-p <tsconfig> --noEmit --incremental false
--pretty false` and the project's own options, with TSC_TS_CACHE=0 (tsc-ts keeps no record of earlier runs); a tool
named in --tsc-ts reads the lib files of --tsc-ts-libs (TSC_TS_LIB_DIR). A round runs each (tool, project, shape)
once, in an order shuffled with a fixed seed, after one warm-up round. Reported per project and shape: the median
wall time, the median peak resident set (/usr/bin/time -l: the process with its threads) and the diagnostics, as a
count and as whether they are the first tool's.
"""
import argparse, hashlib, json, os, platform, random, re, shlex, statistics, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPILER_OPTIONS = ["--composite", "false", "--declaration", "false", "--declarationMap", "false",
                    "--emitDeclarationOnly", "false", "--isolatedDeclarations", "false", "--sourceMap", "false"]
TIME_LINE = re.compile(r"^\s*[\d.]+ real\s+[\d.]+ user\s+[\d.]+ sys\s*$", re.M)


def projects(args):
    c = args.corpora
    table = {
        "compiler": (os.path.join(args.typescript, "src/compiler/tsconfig.json"), COMPILER_OPTIONS),
        "vue": (os.path.join(c, "vue/tsconfig.bench-noemit.json"), []),
        "hono": (os.path.join(c, "hono/tsconfig.bench-noemit.json"), []),
        "zod": (os.path.join(c, "zod/tsconfig.json"), []),
        "playwright": (os.path.join(c, "playwright/tsconfig.json"), []),
    }
    out = {}
    for name in args.projects.split(","):
        if name not in table:
            sys.exit(f"unknown project {name}")
        if not os.path.exists(table[name][0]):
            sys.exit(f"{name}: no {table[name][0]}")
        out[name] = table[name]
    return out


def run_once(argv, env, cwd):
    t0 = time.perf_counter()
    p = subprocess.run(["/usr/bin/time", "-l"] + argv, env=env, cwd=cwd, capture_output=True)
    wall = time.perf_counter() - t0
    err = p.stderr.decode("utf-8", "replace")
    m = list(TIME_LINE.finditer(err))
    report = err[m[-1].start():] if m else ""
    own_err = err[:m[-1].start()] if m else err
    rss = re.search(r"(\d+)\s+maximum resident set size", report)
    out = p.stdout.decode("utf-8", "replace")
    return {"wall": wall, "rss_mib": int(rss.group(1)) / 1048576 if rss else None, "exit": p.returncode,
            "diagnostics": len(re.findall(r"error TS\d+", out + own_err)),
            "hash": hashlib.sha256((out + own_err).encode()).hexdigest()[:16]}


def version(argv):
    try:
        p = subprocess.run(argv + ["--version"], capture_output=True, timeout=60)
        return (p.stdout or p.stderr).decode("utf-8", "replace").strip().splitlines()[0]
    except Exception as e:
        return f"? ({e})"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tool", action="append", required=True, help="LABEL=COMMAND (in the report's order)")
    ap.add_argument("--tsc-ts", default="", help="comma-separated labels of the tools that are tsc-ts")
    ap.add_argument("--tsc-ts-libs", default="")
    ap.add_argument("--typescript", default=os.path.join(ROOT, "build/typescript_603/source"))
    ap.add_argument("--corpora", default=os.path.join(ROOT, "build/bench-corpora"))
    ap.add_argument("--projects", default="compiler,vue,hono,zod,playwright")
    ap.add_argument("--shapes", default="default,one")
    ap.add_argument("--rounds", type=int, default=11)
    ap.add_argument("--seed", type=int, default=19)
    ap.add_argument("--json")
    args = ap.parse_args()

    tools = []
    for spec in args.tool:
        label, _, cmd = spec.partition("=")
        argv = shlex.split(cmd)
        if argv and not os.path.isabs(argv[0]) and os.sep in argv[0]:
            argv[0] = os.path.abspath(argv[0])
        tools.append((label, argv))
    tsc_ts = set(filter(None, args.tsc_ts.split(",")))
    shapes = {"default": [], "one": ["--singleThreaded"], "four": ["--checkers", "4"]}
    chosen = [s for s in args.shapes.split(",") if s]
    projs = projects(args)

    def env_for(label):
        env = dict(os.environ, TSC_TS_CACHE="0")
        if label in tsc_ts and args.tsc_ts_libs:
            env["TSC_TS_LIB_DIR"] = args.tsc_ts_libs
        return env

    cells = [(t, p, s) for t in range(len(tools)) for p in projs for s in chosen]
    samples = {c: [] for c in cells}
    rng = random.Random(args.seed)
    info = {"date": time.strftime("%Y-%m-%d %H:%M %Z"), "machine": platform.platform(),
            "load_start": os.getloadavg(), "versions": {label: version(argv) for label, argv in tools},
            "rounds": args.rounds, "seed": args.seed}
    for r in range(args.rounds + 1):
        order = cells[:]
        rng.shuffle(order)
        for (t, p, s) in order:
            label, argv = tools[t]
            tsconfig, extra = projs[p]
            res = run_once(argv + ["-p", tsconfig, "--noEmit", "--incremental", "false", "--pretty", "false"] + extra
                           + shapes[s], env_for(label), os.path.dirname(tsconfig))
            if r > 0:
                samples[(t, p, s)].append(res)
        print(f"[compare] round {r}/{args.rounds} done ({'warm-up' if r == 0 else 'timed'})", file=sys.stderr, flush=True)
    info["load_end"] = os.getloadavg()

    report = {"info": info, "results": []}
    for s in chosen:
        what = {"default": "each tool as it starts", "one": "--singleThreaded", "four": "--checkers 4"}[s]
        print(f"\n## {s} ({what}): median wall s, peak MiB, diagnostics")
        print("| project | " + " | ".join(label for label, _ in tools) + " |")
        print("|---|" + "---:|" * len(tools))
        for p in projs:
            row = []
            first_hash = None
            for t, (label, _) in enumerate(tools):
                xs = samples[(t, p, s)]
                wall = statistics.median(x["wall"] for x in xs)
                rss = statistics.median(x["rss_mib"] for x in xs if x["rss_mib"] is not None)
                hashes = {x["hash"] for x in xs}
                diags = sorted({x["diagnostics"] for x in xs})
                exits = sorted({x["exit"] for x in xs})
                same = None
                if t == 0:
                    first_hash = hashes
                else:
                    same = hashes == first_hash
                row.append(f"{wall:.3f} s, {rss:.0f} MiB, {'/'.join(map(str, diags))} diag"
                           + ("" if same is None else (" =" if same else " ≠")))
                report["results"].append({"shape": s, "project": p, "tool": label, "wall_median": wall,
                                          "wall_min": min(x["wall"] for x in xs), "rss_median_mib": rss,
                                          "exits": exits, "diagnostics": diags, "output_hashes": sorted(hashes),
                                          "same_output_as_first": same, "walls": [x["wall"] for x in xs]})
            print(f"| {p} | " + " | ".join(row) + " |")
    print(f"\nload {info['load_start']} -> {info['load_end']}; versions: {json.dumps(info['versions'])}")
    if args.json:
        with open(args.json, "w") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
