#!/usr/bin/env python3
"""The time from starting a program to its exit, for programs that do almost nothing (README.md, "Performance").

    python3 scripts/compare_startup.py [--runs 51] LABEL=COMMAND ...
    e.g.    python3 scripts/compare_startup.py garnet=./hello "node=node hello.mjs"

Each command runs --runs times after five untimed runs, the commands interleaved; printed per command: the median
and the minimum wall time, and its standard output, which should be the same for every command.
"""
import argparse, shlex, statistics, subprocess, sys, time


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--runs", type=int, default=51)
    ap.add_argument("commands", nargs="+", help="LABEL=COMMAND")
    args = ap.parse_args()
    cmds = [(c.partition("=")[0], shlex.split(c.partition("=")[2])) for c in args.commands]
    times = {label: [] for label, _ in cmds}
    outputs = {}
    for i in range(args.runs + 5):
        for label, argv in cmds:
            t0 = time.perf_counter()
            p = subprocess.run(argv, capture_output=True)
            dt = time.perf_counter() - t0
            if p.returncode != 0:
                sys.exit(f"{label}: exit {p.returncode}: {p.stderr.decode(errors='replace')[:300]}")
            outputs[label] = p.stdout.decode(errors="replace").strip()
            if i >= 5:
                times[label].append(dt)
    for label, _ in cmds:
        xs = times[label]
        print(f"{label}: median {statistics.median(xs) * 1000:.1f} ms, min {min(xs) * 1000:.1f} ms, "
              f"output {outputs[label]!r}")


if __name__ == "__main__":
    main()
