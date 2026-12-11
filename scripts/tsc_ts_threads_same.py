#!/usr/bin/env python3
"""What a patched tsc-ts build reports where its threads are not all there, or share a file.

    scripts/tsc_ts_threads_same.py ORACLE CANDIDATE [--lib DIR] [--only NAME[,NAME]] [--keep] [-v]

The benchmark's patches change how the parse threads and the checkers are started and how they share
their work (benchmarks/tsc_ts_native/upstream: threads started together, a check on the fixed ranges
with help, a parse thread's file in a scope, a huge container's statements shared). The corpus is one
small file a case and the five projects are checked by threads that all start and all finish: they passed
those patches as first written, which then reported nothing, with status 0, for a program with an error
(Session 372 (7)). The cases here are what a reviewer broke them with, each made fresh:

- a huge module whose statements are shared, in an incremental program and in a build, with a global
  diagnostic that only one statement's check finds (it was the helper's and was dropped);
- a huge module with one error, and a checker killed while the statements are shared (the helper's
  statements were counted as checked);
- a project with an error in every file (a parse thread's scanner, made in one file's scope, was frozen
  with it, and the thread died at the next file's error: the count of files parsed on the main thread);
- a program bound by one library (the number of checkers was decided from another plan);
- every one of them with workers that cannot be forked (TSAOT_WORKER_FORK_FAIL, the runtime's test hook:
  one worker of the starter's, the starter, every worker), where the candidate must print what ORACLE
  prints when nothing fails.

ORACLE is upstream's sources unpatched (`build/up-plain/tsc-ts`), CANDIDATE the patched build. What is
compared is the output, the exit status, and where a case says so a line of the trace or of
`--extendedDiagnostics`. Exit status 0 when every case is the same, 1 when one is not, 2 for an error of
the tool. The lib directory comes from `--lib` or TSC_TS_LIB_DIR; every run has TSC_TS_CACHE=0.
"""
import argparse, json, os, re, shutil, signal, subprocess, sys, tempfile, time

OPTIONS = {'strict': True, 'noEmit': True, 'target': 'es2022', 'module': 'esnext', 'types': []}
PAD = '// padding ' + 'z' * 100 + '\n'


def w(root, rel, text):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w') as f:
        f.write(text)


def cfg(root, files=None, include=None, **options):
    o = dict(OPTIONS)
    o.update(options)
    config = {'compilerOptions': o}
    if files is not None:
        config['files'] = files
    if include is not None:
        config['include'] = include
    w(root, 'tsconfig.json', json.dumps(config))


def shared_module_with_a_global(root, **options):
    """7,000 statements in one module of 240 K characters: its statements are shared; a generator every 500
    statements needs a global type the library does not have (`lib: es5`)."""
    lines = []
    for i in range(7000):
        lines.append(f'export function* gen{i}() {{ yield {i}; }}\n' if i % 500 == 250 else f'export const v{i}: number = {i};\n')
    w(root, 'big.ts', ''.join(lines))
    w(root, 'small.ts', 'export const s: string = "s";\n')
    cfg(root, files=['big.ts', 'small.ts'], target='es2020', lib=['es5'], **options)


def heavy_module_with_an_error(root):
    """300 statements of a few milliseconds each in a module of 210 K characters, one of them an error: the
    30th, which is in the first run of statements a checker without a file of its own takes."""
    keys = ' | '.join(f'"k{i}"' for i in range(4000))   # a mapped type of 4,000 members a statement
    lines = [f'type Keys = {keys};\n', 'type M<N> = { [K in Keys]: [K, N] };\n', 'declare function mk<N extends number>(n: N): M<N>;\n']
    for i in range(300):
        lines.append(f'export const c{i}: {{ [K in Keys]: [K, {i}] }} = mk({i});\n')
        if i == 30:
            lines.append('export const bad: number = "oops";\n')
        lines.append(PAD * 6)
    w(root, 'big.ts', ''.join(lines))
    w(root, 'small.ts', 'export const s: string = "s";\n')
    cfg(root, files=['big.ts', 'small.ts'])


def errors_in_every_file(root):
    """40 files of 12 K characters, each with a statement the binder reports and one the grammar check does."""
    for i in range(40):
        w(root, f'f{i:02d}.ts', f'export const a{i} = {i};\nreturn;\nexport const b{i}: number = "x";\nlet let{i} = 1; let let{i} = 2;\n' + PAD * 110)
    cfg(root, include=['f*.ts'])


def bound_by_a_library(root):
    """Twelve small files that each import one declaration file of 7 M characters."""
    lines = ['export interface I0 { readonly a: number; readonly b: string; readonly c: boolean; readonly prev: I0 | undefined; }\n']
    for i in range(1, 60000):
        lines.append(f'export interface I{i} {{ readonly a: number; readonly b: string; readonly c: boolean; readonly prev: I{i - 1} | undefined; }}\n')
    w(root, 'lib/big.d.ts', ''.join(lines))
    for i in range(12):
        w(root, f's{i}.ts', f'import type {{ I{i} }} from "./lib/big";\nexport const x{i}: I{i} | undefined = undefined;\n' + PAD * 20)
    cfg(root, include=['s*.ts'], skipLibCheck=True, moduleResolution='bundler')


PROJECT = ['-p', 'tsconfig.json', '--pretty', 'false']
FAILS = ['1', 'starter', 'starter,0', '0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32']


def run(binary, root, args, lib, env=None, kill_after=None, seconds=120):
    """(exit status, stdout, stderr); with `kill_after`, SIGKILL to the newest checker of the run after that many seconds."""
    e = dict(os.environ, TSC_TS_CACHE='0')
    if lib:
        e['TSC_TS_LIB_DIR'] = lib
    e.update(env or {})
    p = subprocess.Popen([binary] + args, cwd=root, env=e, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if kill_after is not None:
        time.sleep(kill_after)
        kids = subprocess.run(['pgrep', '-P', str(p.pid)], capture_output=True, text=True).stdout.split()
        grand = []
        for k in kids:
            grand += subprocess.run(['pgrep', '-P', k], capture_output=True, text=True).stdout.split()
        workers = sorted(int(x) for x in (grand or kids))
        if workers:
            try:
                os.kill(workers[-1], signal.SIGKILL)
            except ProcessLookupError:
                pass
    try:
        out, err = p.communicate(timeout=seconds)
    except subprocess.TimeoutExpired:
        p.kill()
        out, err = p.communicate()
        return -1, 'TIMEOUT', ''
    root_real = os.path.realpath(root)
    text = out.decode('utf-8', 'replace').replace(root_real, '<root>').replace(root, '<root>')
    return p.returncode, text, err.decode('utf-8', 'replace')


class Gate:
    def __init__(self, a):
        self.a = a
        self.base = tempfile.mkdtemp(prefix='tsc_ts_threads_')
        self.same = self.differ = 0

    def tree(self, name, make, **kw):
        root = tempfile.mkdtemp(prefix=name + '-', dir=self.base)
        make(root, **kw)
        return root

    def report(self, name, want, got, note=''):
        if want == got:
            self.same += 1
            print(f'same   {name}{note}')
            if self.a.verbose:
                for line in str(want[1]).splitlines()[:6]:
                    print('         ' + line[:200])
        else:
            self.differ += 1
            print(f'DIFFER {name}{note}')
            for label, v in (('oracle', want), ('candidate', got)):
                print(f'    {label}: exit {v[0]}')
                for line in str(v[1]).splitlines()[:6]:
                    print('      ' + line[:220])
                for extra in v[2:]:
                    print(f'      [{extra}]')

    def both(self, name, make, args, extract=None, env=None, **kw):
        """ORACLE and CANDIDATE on trees of their own; `extract` adds something read off stdout and stderr."""
        found = []
        for binary in (self.a.oracle, self.a.candidate):
            code, out, err = run(binary, self.tree(name, make, **kw), args, self.a.lib, env)
            found.append((code, out) if extract is None else (code, extract(out, err)[0], extract(out, err)[1]))
        self.report(name, found[0], found[1])

    def candidate_as_oracle(self, name, make, args, variants, **kw):
        """CANDIDATE under each variant (an environment, or a delay to kill a checker at) against ORACLE undisturbed."""
        want = run(self.a.oracle, self.tree(name, make, **kw), args, self.a.lib)[:2]
        for label, env, kill_after in variants:
            got = run(self.a.candidate, self.tree(name, make, **kw), args, self.a.lib, env, kill_after)[:2]
            self.report(name, want, got, f' [{label}]')


def parsed_on_main(out, err):
    """The diagnostics, and how many files the main thread parsed and how many parse threads failed."""
    m = re.search(r'(\d+) parsed on the main thread', err)
    return out, f'{m.group(1) if m else "?"} files parsed on the main thread, {len(re.findall(r"parsers: thread .* failed", err))} parse threads failed'


def checkers_line(out, err):
    lines = out.splitlines()
    return '\n'.join(l for l in lines if 'error TS' in l), ' '.join(next((l for l in lines if l.strip().startswith('Checkers:')), '?').split())


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('oracle')
    ap.add_argument('candidate')
    ap.add_argument('--lib', default=os.environ.get('TSC_TS_LIB_DIR', ''))
    ap.add_argument('--only', default='')
    ap.add_argument('--keep', action='store_true')
    ap.add_argument('-v', '--verbose', action='store_true')
    a = ap.parse_args()
    a.oracle, a.candidate = os.path.abspath(a.oracle), os.path.abspath(a.candidate)
    if a.lib:
        a.lib = os.path.abspath(a.lib)
    for b in (a.oracle, a.candidate):
        if not os.access(b, os.X_OK):
            print(f'not an executable: {b}', file=sys.stderr)
            return 2
    g = Gate(a)
    fails = [(f'TSAOT_WORKER_FORK_FAIL={f if len(f) < 12 else "every worker"}', {'TSAOT_WORKER_FORK_FAIL': f}, None) for f in FAILS]
    kills = [(f'a checker killed after {d} s', None, d) for d in (0.05, 0.1, 0.15, 0.2, 0.3, 0.5)]
    trace = {'TSC_TS_CHECKERS_TRACE': '1'}
    cases = {
        'incremental_global_two_checkers': lambda: g.both('incremental_global_two_checkers', shared_module_with_a_global, PROJECT + ['--checkers', '2'], incremental=True),
        'incremental_global_default': lambda: g.both('incremental_global_default', shared_module_with_a_global, PROJECT, incremental=True),
        'build_global': lambda: g.both('build_global', shared_module_with_a_global, ['-b', '--pretty', 'false']),
        'plain_global_two_checkers': lambda: g.both('plain_global_two_checkers', shared_module_with_a_global, PROJECT + ['--checkers', '2']),
        'shared_error_two_checkers': lambda: g.both('shared_error_two_checkers', heavy_module_with_an_error, PROJECT + ['--checkers', '2']),
        'shared_error_killed_checker': lambda: g.candidate_as_oracle('shared_error_killed_checker', heavy_module_with_an_error, PROJECT + ['--checkers', '2'], kills),
        'shared_error_no_fork': lambda: g.candidate_as_oracle('shared_error_no_fork', heavy_module_with_an_error, PROJECT + ['--checkers', '2'], fails),
        'errors_in_every_file': lambda: g.both('errors_in_every_file', errors_in_every_file, PROJECT, parsed_on_main, trace),
        'errors_in_every_file_no_fork': lambda: g.candidate_as_oracle('errors_in_every_file_no_fork', errors_in_every_file, PROJECT, fails),
        'bound_by_a_library': lambda: g.both('bound_by_a_library', bound_by_a_library, PROJECT + ['--extendedDiagnostics'], checkers_line),
    }
    only = [n for n in a.only.split(',') if n]
    for n in only:
        if n not in cases:
            print(f'no case {n}; the cases: {" ".join(cases)}', file=sys.stderr)
            return 2
    try:
        for name in only or cases:
            cases[name]()
    finally:
        if a.keep:
            print(f'kept: {g.base}')
        else:
            shutil.rmtree(g.base, ignore_errors=True)
    print(f'runs: same {g.same}, differ {g.differ}')
    return 1 if g.differ else 0


if __name__ == '__main__':
    sys.exit(main())
