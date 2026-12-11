#!/usr/bin/env python3
"""tsc-ts builds against tsrs under the same conditions (docs/TODO.md, Session 372).

    scripts/tsc_ts_vs_tsrs.py --tsc-ts up=build/up-plain/tsc-ts --tsc-ts a4=build/a4-plain/tsc-ts:LIBDIR \\
        [--tsrs BIN] [--lib DIR] [--rounds 9] [--projects compiler,vue,...] [--json out.json]

What is lined up:
- the builds: plain against plain (a tsc-ts build with TSAOT_PGO=off, tsrs's source build without PGO);
- the libraries: tsrs reads the ones it embeds, and a tsc-ts build reads the same files from --lib (the
  directory tsrs embeds them from), unless its own directory is given after a colon (a build of another
  TypeScript version reads that version's);
- the shape of a run, three ways: one thread (`--singleThreaded` both); four checkers, tsgo's default and
  tsrs's (tsc-ts `--checkers 4`, also with `TSC_TS_CHECK_DYNAMIC=0`, the fixed association tsgo makes, where the
  build has it); every core (tsc-ts as it starts, tsrs `--fast`).

Per project and arm: wall time of interleaved rounds (minimum and median, the start rotated), then one counted
run: instructions, cycles and peak resident set, for tsc-ts the main process's and every worker's
(`TSAOT_FORK_TRACE=1`) summed (the resident sets summed count shared pages once per process: an upper bound),
and the diagnostics reported, compared with tsrs's of the same shape.
"""
import argparse, json, os, re, statistics, subprocess, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TSRS = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/bin/tsrs-7.1.0-beta.tsrs3-nopgo"
LIB = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/tsrs-src-7.1.0-beta.tsrs3/crates/tsrs_vfs/libs"
BENCH = "/Users/hiramatsu/dev/bench-corpora"
COMPILER_FLAGS = ["--composite", "false", "--incremental", "false", "--declaration", "false", "--declarationMap", "false",
                  "--emitDeclarationOnly", "false", "--isolatedDeclarations", "false", "--sourceMap", "false"]
PROJECTS = {
    "compiler": (os.path.join(ROOT, "build/typescript_603/source/src/compiler/tsconfig.json"), COMPILER_FLAGS),
    "vue": (os.path.join(BENCH, "vue/tsconfig.bench-noemit.json"), []),
    "hono": (os.path.join(BENCH, "hono/tsconfig.bench-noemit.json"), []),
    "zod": (os.path.join(BENCH, "zod/tsconfig.json"), []),
    "playwright": (os.path.join(BENCH, "playwright/tsconfig.json"), []),
}
SHAPES = ["one thread", "four checkers", "every core"]


def arms_of(args):
    """(shape, label, argv prefix, extra args, env, kind) for every arm."""
    arms = []
    env_rs = dict(os.environ)
    env_rs.pop("TSRS_LIB_PATH", None)
    rs = ["--incremental", "false"]
    arms.append(("one thread", "tsrs", [args.tsrs], rs + ["--singleThreaded"], dict(env_rs, RAYON_NUM_THREADS="1"), "tsrs"))
    arms.append(("four checkers", "tsrs", [args.tsrs], rs, env_rs, "tsrs"))
    arms.append(("every core", "tsrs --fast", [args.tsrs], rs + ["--fast"], env_rs, "tsrs"))
    for spec in args.tsc_ts:
        label, rest = spec.split("=", 1)
        binary, _, lib = rest.partition(":")
        # TSC_TS_CACHE=0: upstream's tsc-ts keeps a record of a project's runs (~/Library/Caches/tsc-ts) and a
        # later run may adopt a configuration the record's samples show faster: a measurement must not depend
        # on the runs before it, nor leave records behind.
        env = dict(os.environ, TSC_TS_LIB_DIR=lib or args.lib, TSC_TS_CACHE="0")
        static = dict(env, TSC_TS_CHECK_DYNAMIC="0")
        arms.append(("one thread", label, [binary], ["--singleThreaded"], env, "tsc-ts"))
        arms.append(("four checkers", label, [binary], ["--checkers", "4"], env, "tsc-ts"))
        arms.append(("every core", label, [binary], [], env, "tsc-ts"))
        if label in args.static:
            arms.append(("four checkers", label + " fixed", [binary], ["--checkers", "4"], static, "tsc-ts"))
            arms.append(("every core", label + " fixed", [binary], [], static, "tsc-ts"))
    return arms


def command(arm, project):
    config, flags = PROJECTS[project]
    return arm[2] + ["-p", config] + flags + ["--noEmit", "--pretty", "false"] + arm[3]


def counted(arm, project):
    env = dict(arm[4], TSAOT_FORK_TRACE="1") if arm[5] == "tsc-ts" else arm[4]
    run = subprocess.run(["/usr/bin/time", "-l"] + command(arm, project), env=env, capture_output=True, text=True)
    err = run.stderr
    number = lambda pattern: int(re.search(pattern, err).group(1))
    insn, cycles, rss = number(r"(\d+)\s+instructions retired"), number(r"(\d+)\s+cycles elapsed"), number(r"(\d+)\s+maximum resident set size")
    workers = 0
    for m in re.finditer(r"\[fork child\] \d+: exit .*?instructions ([\d.]+) G, cycles ([\d.]+) G, max rss (\d+) MB", err):
        insn += float(m.group(1)) * 1e9
        cycles += float(m.group(2)) * 1e9
        rss += int(m.group(3)) << 20
        workers += 1
    out = run.stdout + "\n" + "\n".join(l for l in err.split("\n") if "error TS" in l)
    lines = sorted(l for l in out.split("\n") if l.strip() and not l.startswith("[fork") and "error TS" in l)
    return {"insn_G": insn / 1e9, "cycles_G": cycles / 1e9, "rss_MB": rss / (1 << 20), "workers": workers,
            "diagnostics": len(lines), "lines": lines, "exit": run.returncode}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tsc-ts", action="append", default=[], metavar="LABEL=BINARY[:LIBDIR]")
    ap.add_argument("--static", action="append", default=[], metavar="LABEL", help="also with TSC_TS_CHECK_DYNAMIC=0")
    ap.add_argument("--tsrs", default=TSRS)
    ap.add_argument("--lib", default=LIB)
    ap.add_argument("--rounds", type=int, default=9)
    ap.add_argument("--projects", default=",".join(PROJECTS))
    ap.add_argument("--json")
    args = ap.parse_args()
    arms = arms_of(args)
    report = {}
    for project in args.projects.split(","):
        report[project] = {}
        for shape in SHAPES:
            group = [a for a in arms if a[0] == shape]
            times = {a[1]: [] for a in group}
            rounds = max(3, args.rounds // 2) if shape == "one thread" else args.rounds
            for r in range(rounds):
                for i in range(len(group)):
                    arm = group[(i + r) % len(group)]
                    start = time.perf_counter()
                    subprocess.run(command(arm, project), env=arm[4], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    times[arm[1]].append((time.perf_counter() - start) * 1000)
            rows = {}
            for arm in group:
                row = counted(arm, project)
                row["min_ms"], row["med_ms"] = min(times[arm[1]]), statistics.median(times[arm[1]])
                rows[arm[1]] = row
            base = rows["tsrs" if shape != "every core" else "tsrs --fast"]
            print(f"\n== {project}, {shape}")
            print(f"  {'':14} {'min ms':>8} {'med ms':>8} {'x tsrs':>7} {'insn G':>8} {'x tsrs':>7} {'cyc G':>7} {'rss MB':>7} {'diag':>5}  same as tsrs")
            for label, row in rows.items():
                same = "" if row is base else ("yes" if row["lines"] == base["lines"] else "no")
                print(f"  {label:14} {row['min_ms']:8.1f} {row['med_ms']:8.1f} {row['min_ms'] / base['min_ms']:7.2f} {row['insn_G']:8.2f} "
                      f"{row['insn_G'] / base['insn_G']:7.2f} {row['cycles_G']:7.2f} {row['rss_MB']:7.0f} {row['diagnostics']:5d}  {same}", flush=True)
            report[project][shape] = {k: {f: v for f, v in row.items() if f != "lines"} for k, row in rows.items()}
    if args.json:
        with open(args.json, "w") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
