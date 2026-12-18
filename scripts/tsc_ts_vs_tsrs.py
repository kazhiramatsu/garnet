#!/usr/bin/env python3
"""tsc-ts builds against tsrs under the same conditions (docs/TODO.md, Session 372).

    scripts/tsc_ts_vs_tsrs.py --tsc-ts up=build/up-plain/tsc-ts --tsc-ts a4=build/a4-plain/tsc-ts:LIBDIR \\
        [--tsrs BIN] [--lib DIR] [--rounds 9] [--projects compiler,vue,...] [--json out.json]
        [--fast] [--shape "every core"] [--warmup 1] [--tsc-rs BIN]
        [--shuffle-seed INT] [--gc-trace] [--checker-trace RUNS] [--nursery-mib LABEL=MiB]

The default projects are compiler, vue, hono, zod and playwright. For larger programs
use --projects effect,next,vscode separately. The vscode run can require several GiB.

What is lined up:
- for a plain comparison, build tsc-ts with TSAOT_PGO=off and use tsrs without PGO;
- the libraries: tsrs reads the ones it embeds, and a tsc-ts build reads the same files from --lib (the
  directory tsrs embeds them from), unless its own directory is given after a colon (a build of another
  TypeScript version reads that version's);
- the shape of a run, three ways: one thread (`--singleThreaded` both); four checkers, tsgo's default and
  tsrs's (tsc-ts `--checkers 4`, also with `TSC_TS_CHECK_DYNAMIC=0`, the fixed association tsgo makes, where the
  build has it); every core (tsc-ts as it starts, tsrs `--fast`). With --fast both tools run in
  fast mode in each shape and the four-checker shape pins both to four.

Per project and arm: wall time of interleaved rounds (minimum and median, the start rotated), then one counted
run: instructions, cycles and peak resident set, for tsc-ts the main process's and every fork worker's
(`TSAOT_FORK_TRACE=1`) summed (the resident sets summed count shared pages once per process: an upper bound),
and the diagnostics reported, compared with tsrs's of the same shape.
"""
import argparse, hashlib, json, os, random, re, statistics, subprocess, time
from pathlib import Path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TSRS = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/bin/tsrs-7.1.0-beta.tsrs3-nopgo"
LIB = "/Users/hiramatsu/dev/tsc-rs/target/claude-tools/perf11/tsrs-src-7.1.0-beta.tsrs3/crates/tsrs_vfs/libs"
BENCH = "/Users/hiramatsu/dev/bench-corpora"
COMPILER_FLAGS = ["--composite", "false", "--incremental", "false", "--declaration", "false", "--declarationMap", "false",
                  "--emitDeclarationOnly", "false", "--isolatedDeclarations", "false", "--sourceMap", "false"]
DEFAULT_PROJECTS = "compiler,vue,hono,zod,playwright"
PROJECTS = {
    "compiler": (os.path.join(ROOT, "build/typescript_603/source/src/compiler/tsconfig.json"), COMPILER_FLAGS),
    "vue": (os.path.join(BENCH, "vue/tsconfig.bench-noemit.json"), []),
    "hono": (os.path.join(BENCH, "hono/tsconfig.bench-noemit.json"), []),
    "zod": (os.path.join(BENCH, "zod/tsconfig.json"), []),
    "playwright": (os.path.join(BENCH, "playwright/tsconfig.json"), []),
    "effect": (os.path.join(BENCH, "effect.noindex/packages/effect/tsconfig.bench-noemit.json"), []),
    "next": (os.path.join(BENCH, "next.js/packages/next/tsconfig.bench-noemit.json"), []),
    "vscode": (os.path.join(BENCH, "vscode/src/tsconfig.bench-stable.json"), []),
}
SHAPES = ["one thread", "four checkers", "every core"]


def arms_of(args):
    """(shape, label, argv prefix, extra args, env, kind) for every arm."""
    arms = []
    env_rs = dict(os.environ)
    env_rs.pop("TSRS_LIB_PATH", None)
    fast = ["--fast"] if args.fast else []
    rs = "tsrs --fast" if args.fast else "tsrs"
    arms.append(("one thread", rs, [args.tsrs], fast + ["--singleThreaded"], dict(env_rs, RAYON_NUM_THREADS="1"), "tsrs"))
    arms.append(("four checkers", rs, [args.tsrs], fast + ["--checkers", "4"], env_rs, "tsrs"))
    arms.append(("every core", "tsrs --fast", [args.tsrs], ["--fast"], env_rs, "tsrs"))
    if args.tsc_rs:
        # The tsc-rs CLI selects the preset through TSRS_FAST. Its single
        # threaded checker ignores the preset.
        rust = "tsc-rs fast" if args.fast else "tsc-rs"
        env = dict(env_rs, TSRS_FAST="1" if args.fast else "0")
        arms.append(("one thread", "tsc-rs", [args.tsc_rs], ["--singleThreaded"], dict(env, RAYON_NUM_THREADS="1"), "tsc-rs"))
        arms.append(("four checkers", rust, [args.tsc_rs], ["--checkers", "4"], env, "tsc-rs"))
        arms.append(("every core", "tsc-rs fast", [args.tsc_rs], [], dict(env, TSRS_FAST="1"), "tsc-rs"))
    for spec in args.tsc_ts:
        label, rest = spec.split("=", 1)
        binary, _, lib = rest.partition(":")
        # TSC_TS_CACHE=0: upstream's tsc-ts keeps a record of a project's runs (~/Library/Caches/tsc-ts) and a
        # later run may adopt a configuration the record's samples show faster: a measurement must not depend
        # on the runs before it, nor leave records behind.
        env = dict(os.environ, TSC_TS_LIB_DIR=lib or args.lib, TSC_TS_CACHE="0")
        # Trace messages change wall times and contain nondeterministic timing
        # data that would otherwise count as changes in compiler output.
        for name in ("TSAOT_GC_TRACE", "TSC_TS_CHECKERS_TRACE", "TSC_TS_TIMELINE"):
            env.pop(name, None)
        if label in args.nursery_mib:
            env["TSAOT_GC_NURSERY_BYTES"] = str(args.nursery_mib[label] << 20)
        static = dict(env, TSC_TS_CHECK_DYNAMIC="0")
        arms.append(("one thread", label, [binary], fast + ["--singleThreaded"], dict(env, TSC_TS_PARSE_THREADS="1"), "tsc-ts"))
        arms.append(("four checkers", label, [binary], fast + ["--checkers", "4"], env, "tsc-ts"))
        arms.append(("every core", label, [binary], fast, env, "tsc-ts"))
        if label in args.static:
            arms.append(("four checkers", label + " fixed", [binary], fast + ["--checkers", "4"], static, "tsc-ts"))
            arms.append(("every core", label + " fixed", [binary], fast, static, "tsc-ts"))
    return arms


def command(arm, project):
    config, flags = PROJECTS[project]
    incremental = [] if "--incremental" in flags else ["--incremental", "false"]
    return arm[2] + ["-p", config] + flags + ["--noEmit", "--pretty", "false"] + incremental + arm[3]


def native_build(binary):
    """Record the worker implementation from the native build, including older builds."""
    path = Path(binary).resolve()
    manifest = path.with_name("build.json")
    if path.name != "tsc-ts" or not manifest.is_file():
        return None
    metadata = json.loads(manifest.read_text())
    if "runtime_cc" not in metadata:
        return None
    flags = re.findall(r"(?:^|\s)-DTS_ISO_MODE=(\d+)\b", metadata["runtime_cc"])
    mode = int(flags[-1]) if flags else 0
    return dict(workers="threads" if mode else "fork", iso_mode=mode,
                pgo=metadata.get("pgo", {}).get("mode"), commit=metadata.get("commit"),
                patches=metadata.get("tsc_ts_patches"))


def gc_summary(stderr):
    """Measure concurrent pauses on the runtime's common monotonic clock."""
    budgets, pauses = [], []
    limits = {}
    for line in stderr.splitlines():
        if not line.startswith("[gc] pid="):
            continue
        fields = dict(re.findall(r"(\w+)=([\w.-]+)", line))
        kind = fields.pop("kind")
        if kind == "budget":
            budgets.append({key: int(value) for key, value in fields.items()})
        elif kind in ("young", "full"):
            limit = fields.get("limit", "unknown")
            limits[limit] = limits.get(limit, 0) + 1
            pauses.append((kind, float(fields["start_ms"]), float(fields["pause_ms"])))
    if not budgets and not pauses:
        return None  # A binary without tracing gives no evidence of the collection count.
    edges = []
    for _, start, duration in pauses:
        if duration > 0:
            edges.extend(((round(start, 3), 1), (round(start + duration, 3), -1)))
    active = peak = 0
    for _, change in sorted(edges):  # End before start at equal timestamps.
        active += change
        peak = max(peak, active)
    return dict(budgets=budgets, limits=limits, young=sum(kind == "young" for kind, _, _ in pauses),
                full=sum(kind == "full" for kind, _, _ in pauses), peak_concurrent=peak,
                sum_pause_ms=round(sum(ms for _, _, ms in pauses), 3),
                max_pause_ms=max((ms for _, _, ms in pauses), default=0))


def checker_summary(stderr):
    """Keep interrupted rounds separate. A restart can reuse the same worker IDs."""
    rounds = []
    for line in stderr.splitlines():
        if line.startswith("checkers: start at "):
            rounds.append({"workers": [], "retry": None})
        if not rounds or not line.startswith("checkers: "):
            continue
        current = rounds[-1]
        if "checking on the fixed ranges" in line:
            current["retry"] = ("variance" if "inconsistent variances" in line else
                                "instantiation" if "instantiation limit" in line else "other")
        match = re.match(r"checkers: thread (\d+) checked (\d+) files and (\d+) ranges in ([\d.]+)ms", line)
        if match:
            worker, files, ranges, duration = match.groups()
            current["workers"].append(dict(id=int(worker), files=int(files), ranges=int(ranges),
                                           check_ms=float(duration)))
    if not rounds:
        return None
    return dict(rounds=rounds, restarts=len(rounds) - 1)


def timed(arm, project, trace=None):
    cmd = command(arm, project)
    env = arm[4]
    if trace:
        env = dict(env, **{trace: "1"})
    start = time.perf_counter_ns()
    run = subprocess.run(cmd, env=env, capture_output=True)
    ms = (time.perf_counter_ns() - start) / 1e6
    output = run.stdout + run.stderr
    if (run.returncode not in (0, 1, 2) or (run.returncode and b"error TS" not in output)
            or re.search(rb"error TS(?:5023|5025|5042|5058|6046|6053|18003):", output)):
        raise RuntimeError(f"{cmd} exited {run.returncode} with {run.stderr[:500]!r} {run.stdout[:500]!r}")
    if trace == "TSC_TS_CHECKERS_TRACE":
        return checker_summary(run.stderr.decode(errors="replace"))
    if trace == "TSAOT_GC_TRACE":
        return gc_summary(run.stderr.decode(errors="replace"))
    return {"ms": ms, "exit": run.returncode,
            "output_sha256": hashlib.sha256(run.stdout + b"\0" + run.stderr).hexdigest()}


def work_counts(arm, project):
    """Collect counts separately. Extended diagnostics can substantially inflate wall times."""
    cmd = command(arm, project) + ["--extendedDiagnostics"]
    run = subprocess.run(cmd, env=arm[4], capture_output=True, text=True)
    text = run.stdout + "\n" + run.stderr
    fields = re.findall(r"^ *(Files|Types|Symbols|Instantiations|Checkers|Parse threads): +([0-9]+)\b", text, re.M)
    counts = {name: int(value) for name, value in fields}
    if run.returncode not in (0, 1, 2) or not counts.get("Files") or not counts.get("Types"):
        raise RuntimeError(f"{cmd} did not check a project: {text[:500]}")
    return counts


def counted(arm, project):
    env = dict(arm[4], TSAOT_FORK_TRACE="1") if arm[5] == "tsc-ts" else arm[4]
    run = subprocess.run(["/usr/bin/time", "-l"] + command(arm, project), env=env, capture_output=True, text=True)
    if run.returncode not in (0, 1, 2) or (run.returncode and "error TS" not in run.stdout + run.stderr):
        raise RuntimeError(f"counted run failed: {run.stderr[:500]} {run.stdout[:500]}")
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
    ap.add_argument("--tsc-rs", metavar="BIN", help="also measure a tsc-rs binary with the corresponding TSRS_FAST setting")
    ap.add_argument("--lib", default=LIB)
    ap.add_argument("--rounds", type=int, default=9)
    ap.add_argument("--warmup", type=int, default=1, help="untimed rounds per group")
    ap.add_argument("--shuffle-seed", type=int, help="shuffle the run order each round using this seed")
    ap.add_argument("--gc-trace", action="store_true", help="collect tsc-ts worker budgets and pauses in an extra untimed run")
    ap.add_argument("--checker-trace", type=int, default=0, metavar="RUNS",
                    help="extra untimed tsc-ts runs per parallel shape to measure restarts and worker times")
    ap.add_argument("--nursery-mib", action="append", default=[], metavar="LABEL=MiB",
                    help="override TSAOT_GC_NURSERY_BYTES for this tsc-ts variant")
    ap.add_argument("--fast", action="store_true", help="pass --fast to both compilers")
    ap.add_argument("--shape", action="append", choices=SHAPES, help="limit runs to this shape (repeatable)")
    ap.add_argument("--projects", default=DEFAULT_PROJECTS)
    ap.add_argument("--json")
    args = ap.parse_args()
    if args.checker_trace < 0:
        ap.error("--checker-trace requires a nonnegative number of runs")
    if args.rounds < 1 or args.warmup < 0:
        ap.error("rounds must be positive and warmup must be nonnegative")
    if any(name not in PROJECTS for name in args.projects.split(",")):
        ap.error(f"unknown project in {args.projects}, choose from {', '.join(PROJECTS)}")
    budgets = {}
    for spec in args.nursery_mib:
        label, _, value = spec.partition("=")
        if label not in {item.partition("=")[0] for item in args.tsc_ts} or not value.isdecimal() or int(value) < 1:
            ap.error("--nursery-mib needs an existing --tsc-ts label and a positive MiB count")
        budgets[label] = int(value)
    args.nursery_mib = budgets
    rng = random.Random(args.shuffle_seed) if args.shuffle_seed is not None else None
    arms = arms_of(args)
    builds = {}
    for _, label, cmd, _, _, kind in arms:
        if kind == "tsc-ts" and label not in builds:
            build = builds[label] = native_build(cmd[0])
            if build:
                print(f"{label}  workers={build['workers']}  TS_ISO_MODE={build['iso_mode']}  PGO={build['pgo']}",
                      flush=True)
    report = {}
    for project in args.projects.split(","):
        report[project] = {}
        for shape in args.shape or SHAPES:
            group = [a for a in arms if a[0] == shape]
            samples = {a[1]: [] for a in group}
            if len(samples) != len(group):
                ap.error("each variant must have a unique label")
            for r in range(-args.warmup, args.rounds):
                start = r % len(group)
                order = group[start:] + group[:start]
                if rng is not None:
                    rng.shuffle(order)
                for position, arm in enumerate(order):
                    sample = timed(arm, project)
                    if r >= 0:
                        sample["position"] = position
                        samples[arm[1]].append(sample)
            rows = {}
            for arm in group:
                row = counted(arm, project)
                row["counts"] = work_counts(arm, project)
                row["command"] = command(arm, project)
                if arm[5] == "tsc-ts":
                    row["build"] = builds[arm[1]]
                    row["TSC_TS_LIB_DIR"] = arm[4]["TSC_TS_LIB_DIR"]
                    for key in ("TSAOT_CPUS", "TSC_TS_CHECKERS", "TSC_TS_CHECK_DYNAMIC", "TSC_TS_FAST_LOCALITY",
                                "TSAOT_GC_NURSERY_BYTES", "TSAOT_GC_YOUNG_THRESHOLD", "TSAOT_GC_PAYLOAD_BUDGET_BYTES"):
                        row[key] = arm[4].get(key)
                    if args.gc_trace:
                        row["gc"] = timed(arm, project, trace="TSAOT_GC_TRACE")
                    if args.checker_trace and shape != "one thread":
                        row["checker_traces"] = [timed(arm, project, trace="TSC_TS_CHECKERS_TRACE")
                                                 for _ in range(args.checker_trace)]
                if arm[5] == "tsc-rs":
                    row["TSRS_FAST"] = arm[4]["TSRS_FAST"]
                row["samples"] = samples[arm[1]]
                times = [s["ms"] for s in row["samples"]]
                row["min_ms"], row["med_ms"] = min(times), statistics.median(times)
                row["p95_ms"] = sorted(times)[(95 * len(times) - 1) // 100]
                row["variants"] = len({(s["exit"], s["output_sha256"]) for s in row["samples"]})
                rows[arm[1]] = row
            base = rows[group[0][1]]
            print(f"\n== {project}, {shape}")
            print(f"  {'':14} {'min ms':>8} {'med ms':>8} {'med x':>7} {'insn G':>8} {'x tsrs':>7} {'cyc G':>7} {'rss MB':>7} {'diag':>5} {'outputs':>7}  same as tsrs")
            for label, row in rows.items():
                same = "" if row is base else ("yes" if row["exit"] == base["exit"] and row["lines"] == base["lines"] else "no")
                row["same_diagnostic_headers_as_tsrs"] = same != "no"
                row["median_ratio"] = row["med_ms"] / base["med_ms"]
                paired = [s["ms"] / b["ms"] for s, b in zip(row["samples"], base["samples"])]
                row["paired_median_ratio"] = statistics.median(paired)
                row["wins_vs_tsrs"] = sum(ratio < 1 for ratio in paired)
                row["shuffle_seed"] = args.shuffle_seed
                print(f"  {label:14} {row['min_ms']:8.1f} {row['med_ms']:8.1f} {row['median_ratio']:7.2f} {row['insn_G']:8.2f} "
                      f"{row['insn_G'] / base['insn_G']:7.2f} {row['cycles_G']:7.2f} {row['rss_MB']:7.0f} {row['diagnostics']:5d} {row['variants']:7d}  {same}", flush=True)
                if "gc" in row:
                    gc = row["gc"]
                    if gc is None:
                        print("    GC trace unavailable")
                    else:
                        print(f"    GC young {gc['young']}, full {gc['full']}, concurrent peak {gc['peak_concurrent']}, "
                              f"sum {gc['sum_pause_ms']:.3f} ms, longest {gc['max_pause_ms']:.3f} ms, "
                              f"limits {gc['limits']}")
                if "checker_traces" in row:
                    traces = [t for t in row["checker_traces"] if t is not None]
                    restarts = sum(t["restarts"] for t in traces)
                    print(f"    Parallel traces {len(traces)}/{args.checker_trace}, restarts {restarts}, "
                          f"timed p95 {row['p95_ms']:.1f} ms")
            report[project][shape] = {k: {f: v for f, v in row.items() if f != "lines"} for k, row in rows.items()}
    if args.json:
        with open(args.json, "w") as f:
            json.dump(report, f, indent=1)


if __name__ == "__main__":
    main()
