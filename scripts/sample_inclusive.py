#!/usr/bin/env python3
"""Inclusive time by function, from the system's stack sampler (macOS `sample`).

    scripts/sample_inclusive.py [--seconds N] [--top N] [--match RE] [--keep FILE] [--env K=V ...] -- <command...>

The PC sampler (TSAOT_PROF_PC, scripts/prof_pc.py) says where the instructions are; it cannot say that a
tenth of a compile is spent under `getFlowTypeOfReference`, whose own samples are few and whose callees are
everywhere. `sample` walks the stacks (arm64 keeps the frame records, also with -fomit-frame-pointer), and
this reads its call graph: a function's inclusive count is the count of its outermost frames, so a recursion
is counted once.

The sampler takes a second to read a binary of this size before its first sample, longer than a compile of
half a second lasts: the command is stopped as it starts (SIGSTOP, while it is still in the loader), the
sampler attached, and the command continued once the sampler is sampling. The samples of the stopped
process are in the loader's frames; the shares are of the samples under generated code (the outermost
`fn_...` frames: everything the program does, the runtime it calls included), 1 ms a sample. Only the
thread with the most of them is read (the thread the runtime runs the program on; a compile's
`--singleThreaded` keeps the work there). Names are the generated C's
without their decoration: `fn_123_name_d`, `name_d__full` and `name__i` are `name`. `--match` restricts the
table to the names a regular expression finds; `--keep` leaves the sampler's report in a file.

An entry without a frame (docs/frameless_entry_design.md) and a function the C compiler inlined have no
frame record: their time is their caller's.
"""
import argparse, os, re, signal, subprocess, sys, tempfile, time

LINE = re.compile(r'^([ +!:|]*?)(\d+) (.+?)  \(in ([^)]*)\)')
NAME = re.compile(r'^fn_\d+_(.+?)(?:_d)?(?:__full|__i|__wide)?$')


def plain(sym):
    """(the name without its decoration, whether it is a generated function)"""
    m = NAME.match(sym)
    return (m.group(1), True) if m else (sym, False)


def threads(text):
    """The call graph's threads: [(total, [(depth, count, name)])]."""
    out, cur = [], None
    on = False
    for line in text.splitlines():
        if line.startswith('Call graph:'):
            on = True
            continue
        if not on:
            continue
        if line.startswith('Total number in stack') or line.startswith('Sort by top of stack'):
            break
        m = re.match(r'^\s+(\d+) Thread_', line)
        if m:
            cur = (int(m.group(1)), [])
            out.append(cur)
            continue
        m = LINE.match(line)
        if m and cur is not None:
            name, generated = plain(m.group(3).strip())
            cur[1].append((len(m.group(1)), int(m.group(2)), name, generated))
    return out


def inclusive(frames):
    """(name -> inclusive, name -> self, the samples under generated code): inclusive counts a name's
    outermost frames; self is what its frames have beyond their callees."""
    inc, own = {}, {}
    under = 0
    stack = []   # (depth, name, count, children, generated)
    def close(entry):
        depth, name, count, children, _ = entry
        own[name] = own.get(name, 0) + max(0, count - children)
    for depth, count, name, generated in frames:
        while stack and stack[-1][0] >= depth:
            close(stack.pop())
        if stack:
            stack[-1][3] += count
        if all(e[1] != name for e in stack):
            inc[name] = inc.get(name, 0) + count
        if generated and not any(e[4] for e in stack):
            under += count
        stack.append([depth, name, count, 0, generated])
    while stack:
        close(stack.pop())
    return inc, own, under


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--seconds', type=int, default=10, help='the longest the sampler stays (it ends with the process)')
    ap.add_argument('--top', type=int, default=40)
    ap.add_argument('--match', default='')
    ap.add_argument('--keep', default='')
    ap.add_argument('--env', action='append', default=[])
    ap.add_argument('command', nargs=argparse.REMAINDER)
    a = ap.parse_args()
    cmd = a.command[1:] if a.command and a.command[0] == '--' else a.command
    if not cmd:
        ap.print_usage(sys.stderr)
        return 2
    report = a.keep or tempfile.mktemp(prefix='sample_', suffix='.txt')
    env = dict(os.environ)
    for kv in a.env:
        k, _, v = kv.partition('=')
        env[k] = v
    run = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.kill(run.pid, signal.SIGSTOP)
    sampler = subprocess.Popen(['sample', str(run.pid), str(a.seconds + 3), '1', '-mayDie', '-file', report],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(3.0)   # the sampler has read the binary and is sampling the stopped process
    os.kill(run.pid, signal.SIGCONT)
    run.wait()
    try:
        sampler.wait(timeout=a.seconds + 60)
    except subprocess.TimeoutExpired:
        sampler.kill()
    if not os.path.exists(report):
        print('the sampler wrote no report (did the process end before it attached?)', file=sys.stderr)
        return 2
    text = open(report, errors='replace').read()
    if not a.keep:
        os.unlink(report)
    ts = threads(text)
    if not ts:
        print('no call graph in the report', file=sys.stderr)
        return 2
    # the thread that runs the program (the runtime runs it on a thread of its own, the main thread waits)
    total, inc, own, under = max(((t[0],) + inclusive(t[1]) for t in ts), key=lambda r: r[3])
    if under == 0:
        print('no sample under a generated function (was the process stopped until it ended?)', file=sys.stderr)
        return 2
    print(f'{under} samples under generated code, of {total} of its thread ({len(ts)} threads); exit status {run.returncode}')
    total = under
    rows = sorted(inc.items(), key=lambda kv: -kv[1])
    if a.match:
        rx = re.compile(a.match)
        rows = [r for r in rows if rx.search(r[0])]
    print(f'{"inclusive":>10} {"self":>7}  function')
    for name_, n in rows[:a.top]:
        print(f'{100.0 * n / total:9.2f}% {100.0 * own.get(name_, 0) / total:6.2f}%  {name_}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
